<?php

namespace App\Services;

use App\Models\CampaignUpdate;

class PrivateUpdateAttachments
{
    public static function validName(string $name): bool
    {
        return strlen($name) <= 255 && (bool) preg_match('/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/D', $name) && ! str_contains($name, '..');
    }

    public static function url(CampaignUpdate $update, string $name): string
    {
        return route('campaign.update.attachment', ['campaign' => $update->campaign_id, 'update' => $update->id, 'file' => $name], false);
    }

    public static function path(CampaignUpdate $update, string $name): string
    {
        if (! \Illuminate\Support\Str::isUuid($update->id) || ! self::validName($name)) {
            throw new \InvalidArgumentException('La ruta del adjunto no es válida.');
        }

        return 'updates/'.$update->id.'/'.$name;
    }

    public static function fileName(CampaignUpdate $update, string $url): ?string
    {
        $parts = parse_url($url);
        if ($parts === false || isset($parts['host']) && strcasecmp($parts['host'], parse_url(config('app.url'), PHP_URL_HOST) ?? '') !== 0) {
            return null;
        }
        $path = $parts['path'] ?? '';
        $name = basename($path);
        if (! self::validName($name)) {
            return null;
        }

        return $path === '/storage/updates/'.$name || $path === self::url($update, $name) ? $name : null;
    }

    public static function present(CampaignUpdate $update, array $attachments): array
    {
        foreach ($attachments as &$attachment) {
            if (is_array($attachment) && is_string($attachment['url'] ?? null)) {
                $name = self::fileName($update, $attachment['url']);
                if ($name !== null) {
                    $attachment['url'] = self::url($update, $name);
                }
            }
        }

        return $attachments;
    }
}
