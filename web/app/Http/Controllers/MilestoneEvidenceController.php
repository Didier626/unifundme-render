<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\CampaignMilestone;
use App\Services\CampaignTeamPermissions;
use App\Services\PrivateUpdateAttachments;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class MilestoneEvidenceController extends Controller
{
    public function show(Request $request, Campaign $campaign, CampaignMilestone $milestone, string $evidence)
    {
        abort_unless($milestone->campaign_id === $campaign->id && Str::isUuid($milestone->id) && Str::isUuid($evidence), 404);
        if (! $campaign->isPubliclyReadable()) {
            $user = Auth::guard('sanctum')->user();
            abort_unless($user && $user->is_active && ($user->id === $campaign->creator_id || $user->roles()->whereIn('name', ['admin', 'super_admin'])->exists()
                || CampaignTeamPermissions::forUser($user, $campaign)['manageMilestones']), 404);
        }
        $item = collect($milestone->evidence_urls ?? [])->first(fn ($item) => is_array($item) && ($item['id'] ?? null) === $evidence);
        abort_unless($item && ($item['url'] ?? '') === route('milestone.evidence', ['campaign' => $campaign->id, 'milestone' => $milestone->id, 'evidence' => $evidence], false), 404);
        $nameOnDisk = $item['storage_name'] ?? '';
        abort_unless(is_string($nameOnDisk) && PrivateUpdateAttachments::validName($nameOnDisk), 404);
        $path = 'milestones/'.$milestone->id.'/'.$nameOnDisk;
        abort_unless(Storage::disk('local')->exists($path), 404);
        $name = basename(str_replace('\\', '/', $item['fileName'] ?? 'evidencia'));
        $name = preg_replace('/[\x00-\x1F\x7F]/u', '', $name) ?: 'evidencia';

        return Storage::disk('local')->download($path, $name, ['Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff', 'Content-Security-Policy' => "sandbox; default-src 'none'"]);
    }
}
