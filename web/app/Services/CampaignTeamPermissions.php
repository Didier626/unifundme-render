<?php

namespace App\Services;

use App\Models\Campaign;
use App\Models\CampaignTeamEvent;
use App\Models\CampaignTeamMember;
use App\Models\User;
use Illuminate\Http\Request;

class CampaignTeamPermissions
{
    public const DEFAULTS = ['publishUpdates' => false, 'manageMilestones' => false, 'manageRewards' => false];

    public static function normalize(?array $permissions): array
    {
        return [
            'publishUpdates' => ($permissions['publishUpdates'] ?? false) === true,
            'manageMilestones' => ($permissions['manageMilestones'] ?? false) === true,
            'manageRewards' => ($permissions['manageRewards'] ?? false) === true,
        ];
    }

    public static function forUser(User $user, Campaign $campaign): array
    {
        if (! $user->is_active || $user->isAdministrative()) {
            return self::DEFAULTS;
        }
        if ($user->id === $campaign->creator_id) {
            return array_fill_keys(array_keys(self::DEFAULTS), true);
        }
        $member = CampaignTeamMember::where('campaign_id', $campaign->id)->where('user_id', $user->id)->whereNull('removed_at')->first();

        return self::normalize($member?->permissions);
    }

    public static function writable(Campaign $campaign, string $permission): bool
    {
        return match ($permission) {
            'publishUpdates' => in_array($campaign->status, Campaign::PUBLIC_STATUSES, true),
            'manageMilestones' => ! in_array($campaign->status, ['suspended', 'cancelled', 'failed'], true),
            'manageRewards' => in_array($campaign->status, [...Campaign::PUBLIC_STATUSES, 'completed'], true),
            default => false,
        };
    }

    /** Writers call this again after locking the campaign, shared with permission changes. */
    public static function authorize(Request $request, Campaign $campaign, string $permission, bool $write = false, bool $allowAdmin = false): void
    {
        $user = $request->user();
        abort_unless($user && User::whereKey($user->id)->where('is_active', true)->exists(), 403);
        if ($user->id === $campaign->creator_id || ($allowAdmin && $user->roles()->whereIn('name', ['admin', 'super_admin'])->exists())) {
            return;
        }
        abort_unless(self::forUser($user, $campaign)[$permission] ?? false, 403, 'Tu permiso para esta tarea ya no está disponible. Actualiza la campaña.');
        abort_if($write && ! self::writable($campaign, $permission), 422, 'El estado de la campaña no permite realizar esta tarea.');
    }

    public static function record(Request $request, Campaign $campaign, string $action, string $entityType, string $entityId, array $details = []): void
    {
        CampaignTeamEvent::create(['campaign_id' => $campaign->id, 'actor_id' => $request->user()->id,
            'recipient_id' => $request->user()->id, 'action' => $action, 'entity_type' => $entityType,
            'entity_id' => $entityId, 'details' => $details]);
    }
}
