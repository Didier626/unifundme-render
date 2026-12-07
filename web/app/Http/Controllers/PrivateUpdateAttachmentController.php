<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\CampaignUpdate;
use App\Services\CampaignTeamPermissions;
use App\Services\PrivateUpdateAttachments;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class PrivateUpdateAttachmentController extends Controller
{
    public function show(Request $request, Campaign $campaign, CampaignUpdate $update, string $file)
    {
        abort_unless($update->campaign_id === $campaign->id && PrivateUpdateAttachments::validName($file), 404);
        $permissions = CampaignTeamPermissions::forUser($request->user(), $campaign);
        if (! $permissions['publishUpdates'] && ! ($update->milestone_id && $permissions['manageMilestones'])) {
            CampaignController::authorizeOwner($request, $campaign, true);
        }
        $attachment = collect($update->attachments ?? [])->first(fn ($item) => is_array($item)
            && is_string($item['url'] ?? null) && PrivateUpdateAttachments::fileName($update, $item['url']) === $file);
        abort_unless($attachment, 404);
        $path = PrivateUpdateAttachments::path($update, $file);
        $disk = Storage::disk('local');
        abort_unless($disk->exists($path), 404);
        $name = basename(str_replace('\\', '/', (string) ($attachment['name'] ?? $file)));
        $name = preg_replace('/[\x00-\x1F\x7F]/u', '', $name) ?: 'adjunto';

        return $disk->download($path, $name, [
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "sandbox; default-src 'none'",
        ]);
    }
}
