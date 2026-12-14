<?php

namespace App\Models;

class CampaignMilestone extends Record
{
    public function disbursementRequest()
    {
        return $this->hasOne(CampaignDisbursementRequest::class);
    }

    public function attributesToArray(): array
    {
        $data = parent::attributesToArray();
        foreach ($data['evidence_urls'] ?? [] as $key => $item) {
            if (is_array($item)) {
                unset($item['upload_fingerprint'], $item['storage_name']);
            }
            $data['evidence_urls'][$key] = $item;
        }

        return $data;
    }

    protected $table = 'campaign_milestones';

    protected function casts(): array
    {
        return [
            'target_date' => 'date:Y-m-d',
            'completed_date' => 'date:Y-m-d',
            'progress_percentage' => 'integer',
            'sort_order' => 'integer',
            'disbursement_cents' => 'integer',
            'disbursement_order' => 'integer',
            'evidence_urls' => 'array',
        ];
    }

    public function campaign()
    {
        return $this->belongsTo(Campaign::class);
    }

    public function updates()
    {
        return $this->hasMany(CampaignUpdate::class, 'milestone_id');
    }
}
