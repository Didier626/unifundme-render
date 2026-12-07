<?php

namespace App\Models;

class CampaignTeamEvent extends Record
{
    protected function casts(): array
    {
        return ['details' => 'array'];
    }
    public function actor()
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    public function recipient()
    {
        return $this->belongsTo(User::class, 'recipient_id');
    }
}
