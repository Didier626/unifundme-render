<?php

namespace App\Models;

class CampaignFollow extends Record
{
    protected function casts(): array
    {
        return ['following' => 'boolean', 'updates' => 'boolean', 'closing_reminder' => 'boolean'];
    }
}
