<?php

namespace App\Models;

class CampaignTeamMember extends Record
{
    protected function casts(): array
    {
        return ['joined_at' => 'datetime', 'removed_at' => 'datetime', 'permissions' => 'array', 'permissions_version' => 'integer'];
    }

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
