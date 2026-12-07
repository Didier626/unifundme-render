<?php

namespace App\Services;

use App\Models\Campaign;
use App\Models\CampaignFollow;
use App\Models\CampaignNoticeEvent;
use App\Models\CampaignUpdate;
use App\Models\User;
use App\Support\CampaignTypes;
use Illuminate\Support\Facades\DB;

class CampaignFollowing
{
    public function reminderEligible(Campaign $campaign): bool
    {
        return in_array($campaign->status, ['published', 'partially_funded'], true)
            && in_array($campaign->campaign_type, CampaignTypes::SUPPORTED, true)
            && $campaign->end_date?->isFuture()
            && $campaign->end_date->lte(now()->addDay());
    }

    /** Rechecked by the mail worker, including after a retry or queue delay. */
    public function canDeliver(User $user, array $context): bool
    {
        $campaign = Campaign::find($context['campaignId'] ?? '');
        if (! $campaign || ! $user->is_active) {
            return false;
        }
        $follow = CampaignFollow::where('campaign_id', $campaign->id)->where('user_id', $user->id)
            ->where('following', true)->first();
        if (isset($context['closingAt'])) {
            return $this->reminderEligible($campaign)
                && $campaign->end_date->toIso8601String() === $context['closingAt']
                && $follow?->closing_reminder === true;
        }
        $update = CampaignUpdate::whereKey($context['updateId'] ?? '')->where('campaign_id', $campaign->id)->first();

        return in_array($campaign->status, Campaign::PUBLIC_STATUSES, true) && $update?->is_public
            && ($follow?->updates === true || $campaign->investments()->where('investor_id', $user->id)->where('status', 'completed')->exists());
    }

    private function deliver(Campaign $campaign, string $userId, string $key, string $code, string $title, string $body, array $context): int
    {
        $user = User::find($userId);
        if (! $user || ! $this->canDeliver($user, $context)) {
            return 0;
        }
        $event = CampaignNoticeEvent::firstOrCreate(['user_id' => $userId, 'event_key' => $key], ['campaign_id' => $campaign->id]);
        if (! $event->wasRecentlyCreated) {
            return 0;
        }

        return app(Notifier::class)->send($userId, $code, $title, $body, $campaign->id, data: $context, deliveryContext: $context) ? 1 : 0;
    }

    public function updatePublished(Campaign $campaign, CampaignUpdate $update): int
    {
        return DB::transaction(function () use ($campaign, $update) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->first();
            $update = $current?->updates()->whereKey($update->id)->first();
            if (! $current || ! $update?->is_public || ! in_array($current->status, Campaign::PUBLIC_STATUSES, true)) {
                return 0;
            }
            $donors = $current->investments()->where('status', 'completed')->pluck('investor_id');
            $followers = CampaignFollow::where('campaign_id', $current->id)->where('following', true)->where('updates', true)->pluck('user_id');
            $count = 0;
            foreach ($donors->merge($followers)->unique() as $userId) {
                $count += $this->deliver($current, $userId, 'update:'.$update->id, 'campaign_update',
                    'Nuevo avance de campaña', $current->title.': '.$update->title,
                    ['campaignId' => $current->id, 'updateId' => $update->id]);
            }

            return $count;
        }, 3);
    }

    public function remind(Campaign $campaign): int
    {
        return DB::transaction(function () use ($campaign) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->first();
            if (! $current || ! $this->reminderEligible($current)) {
                return 0;
            }
            $closingAt = $current->end_date->toIso8601String();
            $count = 0;
            foreach (CampaignFollow::where('campaign_id', $current->id)->where('following', true)->where('closing_reminder', true)->pluck('user_id') as $userId) {
                $count += $this->deliver($current, $userId, 'closing:'.$current->id.':'.$closingAt,
                    'campaign_closing_reminder', 'Una campaña que sigues está por cerrar',
                    $current->title.' cierra en las próximas 24 horas.',
                    ['campaignId' => $current->id, 'closingAt' => $closingAt]);
            }

            return $count;
        }, 3);
    }
}
