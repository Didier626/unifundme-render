<?php

namespace App\Console\Commands;

use App\Models\Campaign;
use App\Services\CampaignFollowing;
use Illuminate\Console\Command;

class RemindCampaignFollowers extends Command
{
    protected $signature = 'campaigns:remind-followers';

    protected $description = 'Notify followers of campaigns closing within the next 24 hours';

    public function handle(CampaignFollowing $following): int
    {
        $failed = false;
        foreach (Campaign::whereIn('status', ['published', 'partially_funded'])->where('end_date', '>', now())
            ->where('end_date', '<=', now()->addDay())->lazyById(100) as $campaign) {
            try {
                $following->remind($campaign);
            } catch (\Throwable $error) {
                report($error);
                $failed = true;
                $this->error('No se pudo procesar el recordatorio de la campaña '.$campaign->id);
            }
        }

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
