<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\Investment;
use App\Models\RewardClaim;
use App\Models\RewardClaimIncident;
use App\Models\RewardTier;
use App\Services\CampaignTeamPermissions;
use App\Services\Notifier;
use App\Support\Api;
use App\Support\CampaignTypes;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class RewardController extends Controller
{
    public function index(Request $r, Campaign $campaign)
    {
        $query = $campaign->rewards();
        if (str_ends_with($r->path(), '/all')) {
            CampaignTeamPermissions::authorize($r, $campaign, 'manageRewards', allowAdmin: true);
        } else {
            abort_unless($campaign->isPubliclyReadable(), 404);
            $query->where('is_active', true);
        }

        return Api::ok($query->get());
    }

    private function editable(Request $r, Campaign $c): void
    {
        CampaignController::authorizeOwner($r, $c);
        abort_unless(in_array($c->status, ['draft', 'rejected', 'pending_review', 'in_review']), 422, 'No se pueden modificar recompensas de una campaña activa o finalizada.');
    }

    public function save(Request $r, Campaign $campaign, ?RewardTier $reward = null)
    {
        $this->editable($r, $campaign);
        if ($reward?->exists) {
            abort_unless($reward->campaign_id === $campaign->id, 404);
        }
        $required = $reward?->exists ? 'sometimes' : 'required';
        $data = $r->validate(['title' => "$required|string|max:255", 'description' => 'nullable|string|max:5000', 'amount' => 'sometimes|numeric|min:0', 'minPercentage' => "$required|numeric|min:0|max:100", 'maxPercentage' => "$required|numeric|min:0|max:100", 'currency' => 'sometimes|in:BOB,USD', 'maxClaims' => 'nullable|integer|min:1', 'estimatedDelivery' => 'nullable|date', 'includesShipping' => 'sometimes|boolean', 'shippingDetails' => 'nullable|string|max:5000', 'imageUrl' => 'nullable|string|max:2048', 'expiresAt' => 'nullable|date', 'items' => 'sometimes|array', 'sortOrder' => 'sometimes|integer|min:0', 'isActive' => 'sometimes|boolean']);
        return DB::transaction(function () use ($r, $campaign, $reward, $data) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $this->editable($r, $campaign);
            $reward = $reward?->exists ? $campaign->rewards()->whereKey($reward->id)->lockForUpdate()->firstOrFail() : null;
            abort_if(($data['minPercentage'] ?? $reward?->min_percentage ?? 0) > ($data['maxPercentage'] ?? $reward?->max_percentage ?? 100), 422, 'El porcentaje mínimo debe ser menor o igual al máximo.');
            if (isset($data['maxClaims'])) {
                abort_if($data['maxClaims'] < ($reward?->current_claims ?? 0), 422, 'El cupo es menor al número de recompensas reclamadas.');
            }
            $attrs = Api::snake($data);
            $creating = $reward === null;
            if ($creating) {
                $reward = $campaign->rewards()->create($attrs + ['currency' => $campaign->currency]);
            } else {
                $reward->update($attrs);
            }
            CampaignTypes::requireRewards($campaign);

            return Api::ok($creating ? $reward : $reward->fresh(), $creating ? 201 : 200);
        }, 3);
    }

    public function destroy(Request $r, Campaign $campaign, RewardTier $reward)
    {
        $this->editable($r, $campaign);
        return DB::transaction(function () use ($r, $campaign, $reward) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $this->editable($r, $campaign);
            $reward = $campaign->rewards()->whereKey($reward->id)->lockForUpdate()->firstOrFail();
            abort_if($reward->current_claims > 0, 422, 'La recompensa ya ha sido reclamada.');
            $reward->delete();
            CampaignTypes::requireRewards($campaign);

            return Api::ok();
        }, 3);
    }

    public function claims(Request $r, Campaign $campaign)
    {
        CampaignTeamPermissions::authorize($r, $campaign, 'manageRewards', allowAdmin: true);

        return Api::ok(RewardClaim::with(['investment.investor.investor', 'investment.reward', 'incidents'])->whereHas('investment', fn ($q) => $q->where('campaign_id', $campaign->id))->get()->map(function ($claim) {
            $i = $claim->investment;
            $p = $i->investor?->investor;

            return [
                'claim_id' => $claim->id,
                'claim_status' => $claim->status,
                'investment_status' => $i->status,
                'refunded_amount' => $i->refunded_amount,
                'allowed_statuses' => $claim->allowedStatuses(),
                'tracking_number' => $claim->tracking_number,
                'tracking_url' => $claim->tracking_url,
                'incidents' => $claim->incidents->map(fn ($incident) => [
                    'id' => $incident->id,
                    'status' => $incident->status,
                    'description' => $incident->description,
                    'reported_at' => $incident->created_at,
                    'resolution' => $incident->resolution,
                    'resolved_at' => $incident->resolved_at,
                ])->all(),
                'investment_id' => $i->id,
                'amount' => $i->amount,
                'invested_at' => $i->created_at,
                'reward_title' => $i->reward?->title,
                'reward_id' => $i->reward_tier_id,
                'expires_at' => $i->reward?->expires_at,
                'investor_email' => $i->investor?->email,
                'first_name' => $p?->first_name,
                'last_name' => $p?->last_name,
            ];
        }), 200, false);
    }

    public function updateClaim(Request $r, Campaign $campaign, RewardClaim $claim, Notifier $notifier)
    {
        CampaignTeamPermissions::authorize($r, $campaign, 'manageRewards', true);
        abort_unless($claim->investment->campaign_id === $campaign->id, 404);
        $data = $r->validate(['status' => 'required|in:pending,processing,shipped,delivered,cancelled', 'trackingNumber' => 'nullable|string|max:255', 'trackingUrl' => 'nullable|url:http,https|max:2048']);

        return DB::transaction(function () use ($r, $campaign, $claim, $data, $notifier) {
            // Match the refund lock order and reread state after acquiring the locks.
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            CampaignTeamPermissions::authorize($r, $campaign, 'manageRewards', true);
            $investment = Investment::whereKey($claim->investment_id)->lockForUpdate()->firstOrFail();
            $claim = RewardClaim::whereKey($claim->id)->lockForUpdate()->firstOrFail();
            abort_unless($investment->campaign_id === $campaign->id, 404);
            $claim->setRelation('investment', $investment);
            abort_unless($investment->status === 'completed' && $investment->refunded_amount <= 0, 422, 'No se puede actualizar la recompensa de un aporte reembolsado o no completado.');
            abort_if($claim->status === 'cancelled', 422, 'Esta recompensa está cancelada y no puede reactivarse ni modificarse.');
            abort_if($claim->status === 'issue_reported', 422, 'Resuelve primero la incidencia reportada por el donador.');
            abort_if($claim->status === 'delivered', 422, 'Esta recompensa ya fue entregada y no puede modificarse.');
            $changed = $data['status'] !== $claim->status;
            abort_unless(in_array($data['status'], $claim->allowedStatuses(), true) || (! $changed && $claim->allowedStatuses()), 422, 'Cambio de estado no permitido. Sigue el orden: pendiente, en preparación, enviada y entregada.');
            $hasTrackingData = array_key_exists('trackingNumber', $data) || array_key_exists('trackingUrl', $data);
            abort_if($hasTrackingData && ! ($data['status'] === 'shipped' && ($changed || $claim->status === 'shipped')), 422, 'Los datos de envío solo se pueden registrar mientras la recompensa está en camino.');
            $claim->update([...Api::snake($data), ...($changed && $data['status'] === 'shipped' ? ['shipped_at' => now()] : []), ...($changed && $data['status'] === 'delivered' ? ['delivered_at' => now()] : [])]);
            if ($claim->wasChanged(['status', 'tracking_number', 'tracking_url'])) {
                CampaignTeamPermissions::record($r, $campaign, 'reward_delivery_updated', 'reward_claim', $claim->id, ['status' => $claim->status]);
            }
            if ($changed && in_array($data['status'], ['shipped', 'delivered'])) {
                $notifier->send($investment->investor_id, 'reward_'.$data['status'], 'Recompensa actualizada', $campaign->title.': '.$data['status'], $campaign->id);
            }

            $allowedStatuses = $claim->allowedStatuses();

            return Api::ok([...$claim->fresh()->toArray(), 'allowed_statuses' => $allowedStatuses]);
        }, 3);
    }

    public function reportIncident(Request $r, RewardClaim $claim)
    {
        $data = $r->validate(['description' => 'required|string|min:10|max:3000']);

        return DB::transaction(function () use ($r, $claim, $data) {
            $initialInvestment = Investment::whereKey($claim->investment_id)->firstOrFail();
            Campaign::whereKey($initialInvestment->campaign_id)->lockForUpdate()->firstOrFail();
            $investment = Investment::whereKey($claim->investment_id)->lockForUpdate()->firstOrFail();
            $claim = RewardClaim::whereKey($claim->id)->lockForUpdate()->firstOrFail();

            abort_unless($investment->investor_id === $r->user()->id, 404);
            abort_unless($investment->status === 'completed' && $investment->refunded_amount <= 0, 422, 'No se pueden reportar incidencias de un aporte reembolsado o no completado.');
            abort_if($claim->status === 'cancelled', 422, 'No se pueden reportar incidencias de una recompensa cancelada.');
            abort_if($claim->status === 'issue_reported' || $claim->incidents()->where('status', 'open')->exists(), 422, 'Ya existe una incidencia abierta para esta recompensa.');

            $incident = $claim->incidents()->create([
                'reported_by' => $r->user()->id,
                'previous_claim_status' => $claim->status,
                'description' => trim($data['description']),
            ]);
            $claim->update(['status' => 'issue_reported']);

            return Api::ok($incident, 201);
        }, 3);
    }

    public function resolveIncident(Request $r, Campaign $campaign, RewardClaim $claim, RewardClaimIncident $incident)
    {
        CampaignTeamPermissions::authorize($r, $campaign, 'manageRewards', true);
        $data = $r->validate(['resolution' => 'required|string|min:5|max:3000']);

        return DB::transaction(function () use ($r, $campaign, $claim, $incident, $data) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            CampaignTeamPermissions::authorize($r, $campaign, 'manageRewards', true);
            $investment = Investment::whereKey($claim->investment_id)->lockForUpdate()->firstOrFail();
            $claim = RewardClaim::whereKey($claim->id)->lockForUpdate()->firstOrFail();
            $incident = RewardClaimIncident::whereKey($incident->id)->lockForUpdate()->firstOrFail();

            abort_unless($investment->campaign_id === $campaign->id && $incident->reward_claim_id === $claim->id, 404);
            abort_unless($incident->status === 'open', 422, 'Esta incidencia ya fue atendida.');
            abort_unless(in_array($claim->status, ['issue_reported', 'cancelled'], true), 422, 'La recompensa ya no tiene una incidencia abierta.');

            $incident->update([
                'status' => 'resolved',
                'resolution' => trim($data['resolution']),
                'resolved_by' => $r->user()->id,
                'resolved_at' => now(),
            ]);
            CampaignTeamPermissions::record($r, $campaign, 'reward_incident_resolved', 'reward_incident', $incident->id);

            // If a refund cancelled the reward while the report was open, keep it
            // cancelled. Otherwise restore the delivery step that was interrupted.
            if ($claim->status === 'issue_reported') {
                $claim->update(['status' => $incident->previous_claim_status]);
            }
            $claim->setRelation('investment', $investment);

            return Api::ok([
                'incident' => $incident->fresh(),
                'claim_status' => $claim->fresh()->status,
                'allowed_statuses' => $claim->fresh()->allowedStatuses(),
            ], 200, false);
        }, 3);
    }
}
