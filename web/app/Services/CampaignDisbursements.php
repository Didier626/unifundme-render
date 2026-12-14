<?php

namespace App\Services;

use App\Models\Campaign;
use App\Models\CampaignMilestone;
use App\Models\CampaignWithdrawal;
use App\Support\CampaignTypes;
use Illuminate\Validation\ValidationException;

class CampaignDisbursements
{
    public function __construct(private FinancialMovementAudit $audit) {}

    public static function cents(mixed $amount): int
    {
        return (int) round($amount * 100);
    }

    public function stages(Campaign $campaign)
    {
        return $campaign->milestones()->whereNotNull('disbursement_cents')->reorder()->orderBy('disbursement_order');
    }

    public function replacePlan(Campaign $campaign, array $items): void
    {
        $this->validateTotal($campaign, array_sum(array_column($items, 'amountCents')));
        $existing = $this->stages($campaign)->get()->keyBy('id');
        $kept = [];
        foreach (array_values($items) as $index => $item) {
            $id = isset($item['id']) ? strtolower($item['id']) : null;
            $stage = $id ? $existing->get($id) : $existing->first(fn ($row) => ! isset($kept[$row->id]));
            if ($id && (isset($kept[$id]) || (! $stage && CampaignMilestone::whereKey($id)->exists()))) {
                throw ValidationException::withMessages(['disbursementPlan' => 'Cada hito debe pertenecer al plan de esta campaña y aparecer una sola vez.']);
            }
            $stage ??= $campaign->milestones()->make(['sort_order' => $index]);
            if (! $stage->exists && $id) {
                $stage->id = $id;
            }
            $stage->fill([
                'title' => $item['title'],
                'description' => $item['purpose'],
                'disbursement_evidence' => $item['expectedEvidence'],
                'disbursement_cents' => $item['amountCents'],
                'disbursement_order' => $index,
            ])->save();
            $kept[$stage->id] = true;
        }
        $this->stages($campaign)->whereNotIn('id', array_keys($kept))->update([
            'disbursement_cents' => null, 'disbursement_evidence' => null, 'disbursement_order' => null,
        ]);
    }

    public function validateTotal(Campaign $campaign, ?int $total = null): void
    {
        $total ??= (int) $this->stages($campaign)->sum('disbursement_cents');
        if ($total > self::cents($campaign->goal_amount)) {
            throw ValidationException::withMessages(['disbursementPlan' => 'La suma de los desembolsos por hitos no puede superar la meta de recaudación.']);
        }
    }

    public function hasReachedGoal(Campaign $campaign): bool
    {
        $goal = self::cents($campaign->goal_amount);

        return CampaignTypes::supported($campaign->campaign_type) && $goal > 0 && self::cents($campaign->current_amount) >= $goal;
    }

    public function canRequest(Campaign $campaign): bool
    {
        return $this->hasReachedGoal($campaign)
            && in_array($campaign->status, [...Campaign::CLOSABLE_STATUSES, 'completed'], true);
    }

    public function reservedCents(Campaign $campaign): int
    {
        return (int) $this->stages($campaign)->whereDoesntHave('disbursementRequest', fn ($query) => $query->where('status', 'approved'))->sum('disbursement_cents');
    }

    public function withdraw(Campaign $campaign, int $cents, string $requestId, string $actor, ?CampaignMilestone $stage = null): CampaignWithdrawal
    {
        $withdrawal = $campaign->withdrawals()->create([
            'created_by' => $campaign->creator_id, 'request_id' => $requestId,
            'amount_cents' => $cents, 'currency' => $campaign->currency,
        ]);
        $this->audit->recordWithdrawal($withdrawal, $actor, $stage?->title);

        return $withdrawal;
    }

    public function verifyEvidence(Campaign $campaign, CampaignMilestone $stage, ?string $expenseId, ?string $evidence): void
    {
        $previous = $this->stages($campaign)->where('disbursement_order', '<', $stage->disbursement_order)
            ->reorder()->orderByDesc('disbursement_order')->with('disbursementRequest')->first();
        if (! $previous) {
            abort_if($expenseId !== null, 422, 'El primer desembolso no requiere un gasto anterior.');

            return;
        }

        abort_unless($previous->disbursementRequest?->status === 'approved', 422, 'Primero debe aprobarse el desembolso del hito anterior.');
        abort_unless($previous->status === 'completed', 422, 'Marca el hito anterior como completado antes de solicitar este desembolso.');
        abort_unless($previous->evidence_urls, 422, 'Adjunta evidencia del avance al hito anterior.');
        abort_unless($expenseId && $evidence, 422, 'Describe el avance del hito anterior y selecciona un gasto verificado con comprobante.');
        $priorWithdrawal = $campaign->withdrawals()->where('request_id', $previous->disbursementRequest->id)->firstOrFail();
        $expense = $campaign->financialMovements()->whereKey($expenseId)->where('source', 'manual')->where('type', 'expense')
            ->whereIn('status', ['verified', 'audited'])->whereNotNull('receipt_url')->where('receipt_url', '!=', '')
            ->where('created_at', '>=', $priorWithdrawal->created_at)->first();
        $used = $this->stages($campaign)->where('campaign_milestones.id', '!=', $stage->id)
            ->whereHas('disbursementRequest', fn ($query) => $query->where('expense_id', $expenseId)->whereIn('status', ['pending', 'approved']))->exists();
        abort_unless($expense && ! $used, 422, 'Selecciona un gasto verificado con comprobante, registrado después del desembolso anterior y que aún no se haya usado.');
    }
}
