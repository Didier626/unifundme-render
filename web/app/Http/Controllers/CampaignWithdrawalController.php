<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\CampaignWithdrawal;
use App\Services\CampaignDisbursements;
use App\Support\Api;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CampaignWithdrawalController extends Controller
{
    public function __construct(private CampaignDisbursements $disbursements) {}

    public function show(Request $request, Campaign $campaign)
    {
        CampaignController::authorizeOwner($request, $campaign);

        return Api::ok($this->summary($campaign));
    }

    public function store(Request $request, Campaign $campaign)
    {
        CampaignController::authorizeOwner($request, $campaign);
        $data = $request->validate([
            'amountCents' => 'required|integer|min:1|max:999999999999999',
            'requestId' => 'required|uuid',
        ]);
        $amount = (int) $data['amountCents'];

        return DB::transaction(function () use ($request, $campaign, $data, $amount) {
            // Share the campaign lock with contributions and finalization.
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            CampaignController::authorizeOwner($request, $campaign);
            $previous = $campaign->withdrawals()->where('request_id', $data['requestId'])->first();
            if ($previous) {
                abort_unless($previous->amount_cents === $amount, 409, 'Este retiro ya se registró con otro monto. Consulta el historial.');

                return Api::ok($this->summary($campaign));
            }

            $summary = $this->summary($campaign);
            abort_unless($summary['eligible'], 422, 'Solo puedes retirar fondos de una campaña finalizada que alcanzó su meta.');
            abort_if($amount > $summary['availableCents'], 422, 'El monto supera el saldo disponible para retirar.');

            $this->disbursements->withdraw($campaign, $amount, $data['requestId'], $request->user()->id);

            return Api::ok($this->summary($campaign), 201);
        }, 3);
    }

    private function summary(Campaign $campaign): array
    {
        $raised = CampaignDisbursements::cents($campaign->current_amount);
        $meetsRequirements = $this->disbursements->hasReachedGoal($campaign);
        $eligible = $meetsRequirements && $campaign->status === 'completed';
        $withdrawals = $campaign->withdrawals()->orderByDesc('created_at')->orderByDesc('id')->get();
        $withdrawn = $withdrawals->sum('amount_cents');

        $reserved = $meetsRequirements ? $this->disbursements->reservedCents($campaign) : 0;

        return [
            'currency' => $campaign->currency,
            'raisedCents' => $raised,
            'availableCents' => $eligible ? max(0, $raised - $withdrawn - $reserved) : 0,
            'reservedCents' => $reserved,
            'eligible' => $eligible,
            'readyToFinalize' => $meetsRequirements && in_array($campaign->status, Campaign::CLOSABLE_STATUSES, true),
            'withdrawals' => $withdrawals->map(fn (CampaignWithdrawal $withdrawal) => $withdrawal->only(['id', 'amount_cents', 'currency', 'created_at'])),
        ];
    }

}
