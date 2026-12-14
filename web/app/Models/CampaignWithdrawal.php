<?php

namespace App\Models;

class CampaignWithdrawal extends Record
{
    protected function casts(): array
    {
        return ['amount_cents' => 'integer'];
    }
}
