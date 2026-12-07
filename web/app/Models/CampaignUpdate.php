<?php

namespace App\Models;

class CampaignUpdate extends Record
{
    protected $hidden = ['request_fingerprint'];
    public function attributesToArray(): array
    {
        $data = parent::attributesToArray();
        if (! $this->is_public && is_array($data['attachments'] ?? null)) {
            $data['attachments'] = \App\Services\PrivateUpdateAttachments::present($this, $data['attachments']);
        }

        return $data;
    }

    protected function casts(): array
    {
        return ['attachments' => 'array', 'is_public' => 'boolean'];
    }

    public function campaign()
    {
        return $this->belongsTo(Campaign::class);
    }

    public function milestone()
    {
        return $this->belongsTo(CampaignMilestone::class, 'milestone_id');
    }

    public function author()
    {
        return $this->belongsTo(User::class, 'author_id');
    }
}
