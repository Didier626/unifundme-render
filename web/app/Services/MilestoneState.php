<?php

namespace App\Services;

use App\Models\CampaignMilestone;
use Illuminate\Validation\ValidationException;

class MilestoneState
{
    public static function attributes(array $data, ?CampaignMilestone $current = null): array
    {
        $status = $data['status'] ?? $current?->status ?? 'pending';
        $progress = (int) ($data['progressPercentage'] ?? ($status === 'pending' || ($current?->status === 'completed' && $status !== 'completed') ? 0 : ($current?->progress_percentage ?? 0)));
        if (array_key_exists('sortOrder', $data) && $data['sortOrder'] === null) {
            unset($data['sortOrder']);
        }
        if ($status === 'completed') {
            $progress = 100;
            $date = $data['completedDate'] ?? $current?->completed_date?->toDateString() ?? now()->toDateString();
        } else {
            if ($progress === 100 || ($status === 'pending' && $progress !== 0)) {
                throw ValidationException::withMessages(['progressPercentage' => 'Un hito pendiente tiene avance 0; el avance 100 corresponde a un hito completado.']);
            }
            $date = null;
        }

        return [...\App\Support\Api::snake($data), 'status' => $status, 'progress_percentage' => $progress, 'completed_date' => $date];
    }
}
