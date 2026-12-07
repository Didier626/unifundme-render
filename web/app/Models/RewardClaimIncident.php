<?php

namespace App\Models;

class RewardClaimIncident extends Record
{
    protected function casts(): array
    {
        return ['resolved_at' => 'datetime'];
    }

    public function claim()
    {
        return $this->belongsTo(RewardClaim::class, 'reward_claim_id');
    }

    public function reporter()
    {
        return $this->belongsTo(User::class, 'reported_by');
    }

    public function resolver()
    {
        return $this->belongsTo(User::class, 'resolved_by');
    }
}
