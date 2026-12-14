<?php

namespace App\Services;

use App\Models\Campaign;
use App\Models\CampaignDocument;
use App\Models\EntrepreneurProfile;
use App\Models\InvestorProfile;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

class PrivateFileLinks
{
    // Call only for a private resource response, never arbitrary response text.
    public static function documentData(CampaignDocument $document): array
    {
        $ownerId = Campaign::whereKey($document->campaign_id)->value('creator_id');
        self::authorize($ownerId);
        $data = $document->attributesToArray();
        $path = $document->documentPath();
        if ($path && PrivateFileStorage::exists($path)) {
            $data['file_url'] = self::sign($path, ['document' => $document->id]);
        }

        return $data;
    }

    public static function profileData(EntrepreneurProfile|InvestorProfile $profile): array
    {
        self::authorize($profile->user_id);
        $data = $profile->attributesToArray();
        // Only the direct URL in each stored KYC entry is a file field.
        // Names, bio, metadata and nested values must remain untouched.
        foreach ($data['verification_documents'] ?? [] as $key => $document) {
            if (! is_array($document) || ! is_string($document['url'] ?? null)) {
                continue;
            }
            $url = LegacyKycFiles::privateUrl($document['url']);
            if ($url !== null) {
                $path = substr($url, strlen('/api/v1/private-files/'));
                if (PrivateFileStorage::exists($path)) {
                    $data['verification_documents'][$key]['url'] = self::sign($path, ['profile' => $profile->id, 'kind' => $profile instanceof EntrepreneurProfile ? 'entrepreneur' : 'investor']);
                }
            }
        }

        return $data;
    }

    /** The signed viewer is a short-lived capability, not a public file URL. */
    public static function authorizeDownload(Request $request, string $path): void
    {
        $viewer = $request->query('viewer');
        abort_unless(is_string($viewer) && Str::isUuid($viewer), 403);
        $user = User::find($viewer);
        abort_unless($user && $user->is_active && ! $user->must_change_password, 403);
        $ownerId = null;
        if (str_starts_with($path, 'documents/')) {
            $id = $request->query('document');
            abort_unless(is_string($id) && Str::isUuid($id), 404);
            $document = CampaignDocument::find($id);
            abort_unless($document && $document->documentPath() === $path, 404);
            $ownerId = Campaign::whereKey($document->campaign_id)->value('creator_id');
        } else {
            $id = $request->query('profile');
            $kind = $request->query('kind');
            abort_unless(is_string($id) && Str::isUuid($id)
                && in_array($kind, ['entrepreneur', 'investor'], true), 404);
            $profile = $kind === 'entrepreneur' ? EntrepreneurProfile::find($id) : InvestorProfile::find($id);
            abort_unless($profile, 404);
            $registered = collect($profile->verification_documents ?? [])->contains(fn ($item) => is_array($item)
                && is_string($item['url'] ?? null) && LegacyKycFiles::privateUrl($item['url']) === '/api/v1/private-files/'.$path);
            abort_unless($registered, 404);
            $ownerId = $profile->user_id;
        }
        abort_unless($ownerId !== null && ($user->id === $ownerId
            || $user->roles()->whereIn('name', ['admin', 'super_admin'])->exists()), 403);
    }

    private static function authorize(?string $ownerId): void
    {
        $user = Auth::guard('sanctum')->user();
        abort_unless($user && $user->is_active && $ownerId !== null
            && ($user->id === $ownerId || $user->roles()->whereIn('name', ['admin', 'super_admin'])->exists()), 403);
    }

    private static function sign(string $path, array $scope): string
    {
        return URL::temporarySignedRoute('private.file', now()->addMinutes(15), ['path' => $path, 'viewer' => Auth::guard('sanctum')->id(), ...$scope]);
    }
}
