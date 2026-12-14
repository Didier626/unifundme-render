<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\CampaignDisbursementRequest;
use App\Models\CampaignMilestone;
use App\Models\User;
use App\Services\CampaignDisbursements;
use App\Services\Notifier;
use App\Support\Api;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CampaignDisbursementController extends Controller
{
    public function __construct(private CampaignDisbursements $disbursements) {}

    public function show(Request $request, Campaign $campaign)
    {
        CampaignController::authorizeOwner($request, $campaign, true);
        $stages = $this->disbursements->stages($campaign)->with('disbursementRequest')->get();
        $canRequest = $this->disbursements->canRequest($campaign);
        $outstanding = $stages->first(fn ($stage) => $stage->disbursementRequest?->status !== 'approved');
        $previous = $outstanding && $outstanding->disbursement_order > 0 ? $stages->get($outstanding->disbursement_order - 1) : null;
        $previousIncomplete = $previous && ($previous->status !== 'completed' || ! $previous->evidence_urls);
        $priorWithdrawal = $previous?->disbursementRequest ? $campaign->withdrawals()->where('request_id', $previous->disbursementRequest->id)->first() : null;
        $expenses = $priorWithdrawal ? $campaign->financialMovements()->where('source', 'manual')->where('type', 'expense')
            ->whereIn('status', ['verified', 'audited'])->whereNotNull('receipt_url')->where('receipt_url', '!=', '')
            ->where('created_at', '>=', $priorWithdrawal->created_at)
            ->whereNotIn('id', $stages->map(fn ($stage) => $stage->disbursementRequest)
                ->filter(fn ($entry) => $entry?->status === 'approved')->pluck('expense_id')->filter())
            ->get(['id', 'concept', 'amount', 'currency', 'receipt_url']) : [];

        return Api::ok([
            'currency' => $campaign->currency,
            'canRequest' => $canRequest,
            'nextStageId' => $canRequest && ! $previousIncomplete ? $outstanding?->id : null,
            'previousIncomplete' => $previousIncomplete,
            'expenses' => $expenses,
            'stages' => $stages->map(fn (CampaignMilestone $stage) => [
                ...$stage->only(['id', 'title', 'description', 'disbursement_cents', 'disbursement_evidence', 'disbursement_order']),
                'request' => $stage->disbursementRequest?->only(['status', 'revision', 'evidence', 'review_notes', 'expense_id']),
                'receipt' => $stage->disbursementRequest?->expense_id ? $campaign->financialMovements()
                    ->whereKey($stage->disbursementRequest->expense_id)->first(['concept', 'amount', 'currency', 'receipt_url']) : null,
            ]),
        ]);
    }

    public function store(Request $request, Campaign $campaign, string $milestone, Notifier $notifier)
    {
        CampaignController::authorizeOwner($request, $campaign);
        $data = $request->validate(['evidence' => 'nullable|string|max:2000', 'expenseId' => 'nullable|uuid']);

        return DB::transaction(function () use ($request, $campaign, $milestone, $data, $notifier) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            CampaignController::authorizeOwner($request, $campaign);
            $stage = $this->disbursements->stages($campaign)->whereKey($milestone)->firstOrFail();
            $existing = $stage->disbursementRequest;
            if ($existing && $existing->status !== 'rejected') {
                return Api::ok(['status' => $existing->status]);
            }
            abort_unless($this->disbursements->canRequest($campaign), 422, 'Debes alcanzar el 100 % de la meta para solicitar un desembolso.');
            $expenseId = $data['expenseId'] ?? null;
            $evidence = $data['evidence'] ?? null;
            $this->disbursements->verifyEvidence($campaign, $stage, $expenseId, $evidence);
            $attributes = ['status' => 'pending', 'revision' => ($existing?->revision ?? 0) + 1,
                'expense_id' => $expenseId, 'evidence' => $evidence, 'reviewed_by' => null, 'review_notes' => null];
            $submission = $stage->disbursementRequest()->updateOrCreate([], $attributes);
            $reviewers = User::where('is_active', true)
                ->whereHas('roles', fn ($query) => $query->whereIn('name', ['admin', 'super_admin']))
                ->pluck('id');
            $amount = number_format($stage->disbursement_cents / 100, 2, ',', '.');
            $notifier->sendToMany(
                $reviewers,
                'financial_milestone_disbursement_requested',
                'Solicitud de desembolso por hito',
                "La campaña «{$campaign->title}» solicita {$campaign->currency} {$amount} para el hito «{$stage->title}».",
                $campaign->id,
                actionUrl: '/admin/campaigns?'.http_build_query(['campaignId' => $campaign->id, 'milestoneId' => $stage->id]),
                data: ['milestoneId' => $stage->id, 'revision' => $submission->revision],
            );

            return Api::ok(['status' => 'pending'], 201);
        }, 3);
    }

    public function review(Request $request, Campaign $campaign, string $milestone, Notifier $notifier)
    {
        $data = $request->validate(['decision' => 'required|in:approve,reject', 'revision' => 'required|integer|min:1',
            'notes' => 'required_if:decision,reject|nullable|string|max:2000']);

        return DB::transaction(function () use ($request, $campaign, $milestone, $notifier, $data) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $stage = $this->disbursements->stages($campaign)->whereKey($milestone)->firstOrFail();
            /** @var CampaignDisbursementRequest $submission */
            $submission = $stage->disbursementRequest()->firstOrFail();
            abort_if((int) $submission->revision !== (int) $data['revision'], 409, 'La evidencia cambió. Actualiza la lista antes de revisar la solicitud.');
            $decision = $data['decision'] === 'approve' ? 'approved' : 'rejected';
            if ($submission->status === $decision) {
                return Api::ok(['status' => $decision]);
            }
            abort_unless($submission->status === 'pending', 422, 'La solicitud ya fue revisada.');
            if ($decision === 'approved') {
                abort_unless($this->disbursements->canRequest($campaign), 422, 'El estado o la recaudación actual no permite desembolsos.');
                $this->disbursements->verifyEvidence($campaign, $stage, $submission->expense_id, $submission->evidence);
                $remaining = CampaignDisbursements::cents($campaign->current_amount) - $campaign->withdrawals()->sum('amount_cents');
                abort_if($remaining < $stage->disbursement_cents, 422, 'El saldo de la campaña no cubre este desembolso.');
                $withdrawal = $this->disbursements->withdraw($campaign, (int) $stage->disbursement_cents, $submission->id, $request->user()->id, $stage);
                $donorIds = $campaign->investments()->where('status', 'completed')->distinct()->pluck('investor_id');
                $amount = number_format($withdrawal->amount_cents / 100, 2, ',', '.');
                $notifier->sendToMany(
                    $donorIds,
                    'financial_milestone_disbursed',
                    'Desembolso por hito registrado',
                    "En {$campaign->title} se registró un desembolso simulado de {$withdrawal->currency} {$amount} para el hito «{$stage->title}».",
                    $campaign->id,
                    data: ['milestoneId' => $stage->id, 'amountCents' => $withdrawal->amount_cents, 'currency' => $withdrawal->currency],
                );
            }
            $submission->update(['status' => $decision, 'reviewed_by' => $request->user()->id, 'review_notes' => $data['notes'] ?? null]);
            $notifier->send($campaign->creator_id, 'disbursement_'.$decision, $decision === 'approved' ? 'Desembolso aprobado' : 'Desembolso rechazado', $stage->title, $campaign->id);

            return Api::ok(['status' => $decision]);
        }, 3);
    }
}
