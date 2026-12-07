<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\CampaignFollow;
use App\Support\Api;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CampaignFollowController extends Controller
{
    private function state(Request $request, string $campaignId): array
    {
        $follow = CampaignFollow::where('user_id', $request->user()->id)->where('campaign_id', $campaignId)->first();

        return [
            'following' => $follow?->following ?? false,
            'updates' => $follow?->updates ?? true,
            'closingReminder' => $follow?->closing_reminder ?? true,
            'canFollow' => Campaign::whereKey($campaignId)->whereIn('status', Campaign::PUBLIC_STATUSES)->exists(),
        ];
    }

    public function show(Request $request, string $campaignId)
    {
        return Api::ok($this->state($request, $campaignId));
    }

    public function save(Request $request, string $campaignId)
    {
        $data = $request->validate(['following' => 'required|boolean', 'updates' => 'required|boolean', 'closingReminder' => 'required|boolean']);

        return DB::transaction(function () use ($request, $campaignId, $data) {
            $campaign = Campaign::whereKey($campaignId)->lockForUpdate()->first();
            if ($data['following']) {
                abort_unless($campaign && in_array($campaign->status, Campaign::PUBLIC_STATUSES, true), 404);
            }
            CampaignFollow::updateOrCreate(['user_id' => $request->user()->id, 'campaign_id' => $campaignId], [
                'following' => $data['following'], 'updates' => $data['updates'], 'closing_reminder' => $data['closingReminder'],
            ]);

            return Api::ok($this->state($request, $campaignId));
        });
    }
}
