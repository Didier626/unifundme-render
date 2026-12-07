<?php

namespace App\Support;

use App\Models\Notification;

class NotificationDestination
{
    public static function forNotification(Notification $notification): ?string
    {
        $url = self::normalize($notification);
        if ($url && preg_match('~^/campaign/([a-zA-Z0-9_-]+)(?:[?#]|$)~', $url, $match)
            && $notification->reference_type === 'campaign' && $notification->reference_id === $match[1]) {
            $campaign = $notification->campaign;
            if ($campaign && $campaign->creator_id === $notification->user_id && ! $campaign->isPubliclyReadable()) {
                return '/entrepreneur-campaigns?campaignId='.rawurlencode($campaign->id);
            }
        }
        return $url;
    }

    private static function normalize(Notification $notification): ?string
    {
        $url = trim($notification->action_url ?? '');
        $campaignId = $notification->reference_type === 'campaign' ? $notification->reference_id : null;

        // Historical notices used routes from an earlier web interface. Resolve
        // them on read as well as creation, without rewriting the user's history.
        if (preg_match('~^/entrepreneur/campaigns/([a-zA-Z0-9_-]+)/?$~', $url, $match)) {
            return '/campaign/'.$match[1];
        }
        if (in_array($url, ['/entrepreneur/campaigns', '/entrepreneur/campaigns/'], true)) {
            return $campaignId ? '/campaign/'.rawurlencode($campaignId) : '/entrepreneur-campaigns';
        }
        if (in_array($url, ['/investor/investments', '/investor/investments/'], true)) {
            return '/dashboard?tab=contributions';
        }
        if ($url === '' && $campaignId) {
            return '/campaign/'.rawurlencode($campaignId);
        }

        // Unknown routes would silently redirect to the landing page. A notice
        // without a supported destination remains readable without a false link.
        $path = parse_url($url, PHP_URL_PATH);
        if (! str_starts_with($url, '/') || str_starts_with($url, '//') || str_contains($url, '\\')) {
            return null;
        }
        return is_string($path) && preg_match('~^/(?:explore|saved-campaigns|campaign-invitations|shared-campaigns|donatok|dashboard|profile|entrepreneur-profile|entrepreneur-campaigns|account-settings|notifications|superadmin|chat(?:/[a-zA-Z0-9_-]+)?|campaign/[a-zA-Z0-9_-]+|campaign-team/[a-zA-Z0-9_-]+|admin(?:/(?:profile|account-settings|notifications|users|kyc|expenses|campaigns(?:/review)?))?)/?$~', $path)
            ? $url : null;
    }
}
