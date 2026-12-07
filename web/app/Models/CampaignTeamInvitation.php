<?php

namespace App\Models;

class CampaignTeamInvitation extends Record
{
    protected function casts(): array
    {
        return ['expires_at' => 'datetime', 'responded_at' => 'datetime'];
    }

    public function effectiveStatus(): string
    {
        return $this->status === 'pending' && $this->expires_at->lte(now()) ? 'expired' : $this->status;
    }

    public function campaign()
    {
        return $this->belongsTo(Campaign::class);
    }

    public function recipient()
    {
        return $this->belongsTo(User::class, 'recipient_id');
    }

    public function inviter()
    {
        return $this->belongsTo(User::class, 'invited_by');
    }

    public function apiData(): array
    {
        $eligible = $this->recipient && ! $this->recipient->isAdministrative();
        $member = CampaignTeamMember::where('campaign_id', $this->campaign_id)->where('user_id', $this->recipient_id)
            ->whereNull('removed_at')->first();
        $invitations = self::where('campaign_id', $this->campaign_id)->where('recipient_id', $this->recipient_id);
        $latestId = (clone $invitations)->where('status', 'pending')->where('expires_at', '>', now())->value('id')
            ?? $invitations->latest()->orderByDesc('id')->value('id');

        return [
            'id' => $this->id, 'campaignId' => $this->campaign_id,
            'campaignTitle' => $this->campaign?->title, 'recipientEmail' => $this->recipient?->email,
            'inviterEmail' => $this->inviter?->email, 'status' => $this->effectiveStatus(),
            'createdAt' => $this->created_at, 'expiresAt' => $this->expires_at, 'respondedAt' => $this->responded_at,
            'canRead' => $eligible && $member?->invitation_id === $this->id,
            'canResend' => $eligible && ! $member && $latestId === $this->id,
        ];
    }

    public function canNotify(User $user): bool
    {
        return ! $user->isAdministrative() && $this->recipient_id === $user->id && $this->effectiveStatus() === 'pending'
            && $this->campaign?->creator_id === $this->invited_by
            && $this->inviter?->is_active === true;
    }
}
