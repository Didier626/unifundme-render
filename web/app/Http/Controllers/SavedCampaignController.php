<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\SavedCampaign;
use App\Support\Api;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SavedCampaignController extends Controller
{
    public function index(Request $request)
    {
        $query = SavedCampaign::where('user_id', $request->user()->id)
            ->with(['campaign' => fn ($query) => $query->publiclyReadable()])
            ->orderByDesc('created_at')->orderByDesc('id');

        return Api::ok(Api::page($query, $request, function ($saved) {
            $campaign = $saved->campaign;

            return [
                'campaign_id' => $saved->campaign_id,
                'saved_at' => $saved->created_at,
                'campaign' => $campaign ? [
                    'id' => $campaign->id,
                    'title' => $campaign->title,
                    'short_description' => $campaign->short_description,
                    'cover_image_url' => $campaign->cover_image_url,
                    'status' => $campaign->status,
                ] : null,
            ];
        }));
    }

    public function show(Request $request, string $campaignId)
    {
        return Api::ok(['saved' => SavedCampaign::where('user_id', $request->user()->id)
            ->where('campaign_id', $campaignId)->exists()]);
    }

    public function store(Request $request, string $campaignId)
    {
        return DB::transaction(function () use ($request, $campaignId) {
            $campaign = Campaign::whereKey($campaignId)->lockForUpdate()->firstOrFail();
            abort_unless($campaign->isPubliclyReadable(), 404);
            SavedCampaign::firstOrCreate(['user_id' => $request->user()->id, 'campaign_id' => $campaign->id]);

            return Api::ok(['saved' => true]);
        });
    }

    public function destroy(Request $request, string $campaignId)
    {
        SavedCampaign::where('user_id', $request->user()->id)->where('campaign_id', $campaignId)->delete();

        return Api::ok(['saved' => false]);
    }
}
