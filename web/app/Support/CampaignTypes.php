<?php

namespace App\Support;

use App\Models\Campaign;
use Illuminate\Validation\ValidationException;

class CampaignTypes
{
    public const SUPPORTED = ['donation', 'reward'];

    public static function supported(?string $type): bool
    {
        return in_array($type, self::SUPPORTED, true);
    }

    public static function requireSupported(?string $type): void
    {
        abort_unless(self::supported($type), 422, 'La modalidad de esta campaña no está disponible. Solo se admiten donaciones y campañas con recompensas.');
    }

    public static function requireRewards(Campaign $campaign): void
    {
        if ($campaign->campaign_type !== 'reward') {
            return;
        }

        $available = $campaign->rewards()
            ->where('is_active', true)
            ->where('currency', $campaign->currency)
            ->where('max_percentage', '>', 0)
            ->where(fn ($query) => $query->whereNull('expires_at')->orWhere('expires_at', '>', now()))
            ->where(fn ($query) => $query->whereNull('max_claims')->orWhereColumn('current_claims', '<', 'max_claims'))
            ->exists();

        if (! $available) {
            throw ValidationException::withMessages([
                'rewards' => 'Agrega al menos una recompensa disponible para la modalidad «Con recompensas».',
            ]);
        }
    }
}
