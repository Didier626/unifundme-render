<?php

namespace App\Services;

use App\Models\{Campaign, CampaignFundingPlan};
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class FundingPlanBudget
{
    public static function money(mixed $value): string
    {
        return number_format((float) $value, 2, '.', '');
    }

    public static function percentage(mixed $amount, mixed $goal): float
    {
        $goal = self::money($goal);
        if (bccomp($goal, '0', 2) <= 0) {
            return 0;
        }
        $ratio = bcdiv(bcmul(self::money($amount), '100', 6), $goal, 6);

        return (float) bcdiv(bcadd($ratio, '0.005', 6), '1', 2);
    }

    public static function present(Campaign $campaign): array
    {
        return $campaign->fundingPlan->map(fn ($item) => self::itemData($item, $campaign))->all();
    }

    public static function itemData(CampaignFundingPlan $item, Campaign $campaign): array
    {
        return [
            ...\Illuminate\Support\Arr::only($item->attributesToArray(), ['id', 'campaign_id', 'category', 'description', 'amount', 'sort_order', 'created_at', 'updated_at']),
            'percentage' => self::percentage($item->amount, $campaign->goal_amount),
        ];
    }

    public function replace(Campaign $campaign, array $items)
    {
        $items = array_map(fn ($item) => isset($item['id']) ? [...$item, 'id' => strtolower($item['id'])] : $item, $items);
        return DB::transaction(function () use ($campaign, $items) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            abort_unless(in_array($current->status, ['draft', 'rejected'], true), 422, 'Solo se pueden editar campañas en borrador o rechazadas.');
            if (count($items) > 30) {
                throw ValidationException::withMessages(['fundingPlan' => 'El plan admite hasta 30 partidas.']);
            }
            $ids = [];
            foreach ($items as $item) {
                if (isset($item['id'])) {
                    if (in_array($item['id'], $ids, true)) {
                        throw ValidationException::withMessages(['fundingPlan' => 'Una partida no puede repetirse en el mismo plan.']);
                    }
                    $ids[] = $item['id'];
                }
            }
            if ($ids && CampaignFundingPlan::whereIn('id', $ids)->where('campaign_id', '!=', $current->id)->exists()) {
                throw ValidationException::withMessages(['fundingPlan' => 'Hay una partida que no pertenece a esta campaña.']);
            }
            $existing = $current->fundingPlan()->get();
            $kept = [];
            foreach (array_values($items) as $index => $input) {
                $item = isset($input['id']) ? $existing->firstWhere('id', $input['id']) : ($ids === [] ? $existing->get($index) : null);
                $item ??= $current->fundingPlan()->make();
                if (! $item->exists && isset($input['id'])) {
                    $item->id = $input['id'];
                }
                $percentage = self::percentage($input['amount'], $current->goal_amount);
                $item->fill([
                    'category' => $input['category'], 'description' => $input['description'] ?? null,
                    'amount' => self::money($input['amount']),
                    // The legacy DECIMAL(5,2) cache cannot hold 1000% or more.
                    // Reads always derive the ratio from the amount and goal.
                    'percentage' => $percentage <= 999.99 ? $percentage : null,
                    'sort_order' => $input['sortOrder'] ?? $index,
                ]);
                if (! $item->exists || $item->isDirty()) {
                    $item->save();
                }
                $kept[] = $item->id;
            }
            $current->fundingPlan()->whereNotIn('id', $kept)->delete();

            return $current->fundingPlan()->get();
        });
    }

    public function append(Campaign $campaign, array $item)
    {
        return DB::transaction(function () use ($campaign, $item) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $items = $this->inputs($current);
            $item['sortOrder'] ??= min(2147483647, ($current->fundingPlan()->max('sort_order') ?? -1) + 1);
            $items[] = $item;
            $saved = $this->replace($current, $items);

            return $saved->first(fn ($row) => ! in_array($row->id, array_column($items, 'id'), true));
        });
    }

    public function remove(Campaign $campaign, string $id): void
    {
        DB::transaction(function () use ($campaign, $id): void {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $current->fundingPlan()->whereKey($id)->firstOrFail();
            $this->replace($current, array_values(array_filter($this->inputs($current), fn ($item) => $item['id'] !== $id)));
        });
    }

    public function inputs(Campaign $campaign): array
    {
        return $campaign->fundingPlan()->get()->map(fn ($item) => [
            'id' => $item->id, 'category' => $item->category, 'description' => $item->description,
            'amount' => $item->amount, 'sortOrder' => $item->sort_order,
        ])->all();
    }
}
