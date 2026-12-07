<?php

namespace App\Models;

class SavedCampaign extends Record
{
    public function campaign()
    {
        return $this->belongsTo(Campaign::class);
    }
}
