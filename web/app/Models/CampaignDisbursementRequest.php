<?php

namespace App\Models;

class CampaignDisbursementRequest extends Record
{
    public function milestone()
    {
        return $this->belongsTo(CampaignMilestone::class, 'campaign_milestone_id');
    }
}
