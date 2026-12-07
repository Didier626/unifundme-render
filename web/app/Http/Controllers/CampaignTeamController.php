<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\CampaignTeamEvent;
use App\Models\CampaignTeamInvitation;
use App\Models\CampaignTeamMember;
use App\Models\User;
use App\Services\CampaignTeamPermissions;
use App\Services\Notifier;
use App\Support\Api;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class CampaignTeamController extends Controller
{
    private function owner(Request $request, Campaign $campaign): void
    {
        abort_unless($campaign->creator_id === $request->user()->id, 403, 'Solo el propietario puede administrar el equipo.');
    }

    private function activeUser(string $id): User
    {
        $user = User::whereKey($id)->lockForUpdate()->firstOrFail();
        abort_unless($user->is_active, 403, 'La cuenta está suspendida.');

        return $user;
    }

    private function event(Campaign $campaign, User $actor, string $recipientId, string $action, ?string $invitationId = null): void
    {
        CampaignTeamEvent::create(['campaign_id' => $campaign->id, 'actor_id' => $actor->id,
            'recipient_id' => $recipientId, 'invitation_id' => $invitationId, 'action' => $action]);
    }

    public function index(Request $request, Campaign $campaign)
    {
        $this->owner($request, $campaign);
        $invitations = CampaignTeamInvitation::where('campaign_id', $campaign->id)->with(['campaign', 'recipient', 'inviter'])
            ->orderByDesc('created_at')->orderByDesc('id');
        $members = CampaignTeamMember::where('campaign_id', $campaign->id)->whereNull('removed_at')->with('user')->orderBy('joined_at')->get();
        $events = CampaignTeamEvent::where('campaign_id', $campaign->id)->with(['actor', 'recipient'])->latest()->orderByDesc('id')->limit(20)->get();

        return Api::ok([
            'members' => $members->map(fn ($member) => ['userId' => $member->user_id, 'email' => $member->user?->email, 'joinedAt' => $member->joined_at,
                'permissions' => CampaignTeamPermissions::normalize($member->permissions), 'permissionsVersion' => $member->permissions_version]),
            'invitations' => Api::page($invitations, $request, fn ($invitation) => $invitation->apiData()),
            'recentEvents' => $events->map(fn ($event) => ['id' => $event->id, 'actorEmail' => $event->actor?->email,
                'recipientEmail' => $event->recipient?->email, 'action' => $event->action, 'createdAt' => $event->created_at,
                'entityType' => $event->entity_type, 'entityId' => $event->entity_id, 'details' => $event->details]),
        ]);
    }

    public function invite(Request $request, Campaign $campaign, Notifier $notifier)
    {
        $this->owner($request, $campaign);
        $request->merge(['email' => mb_strtolower(trim((string) $request->input('email')))]);
        $data = $request->validate(['email' => 'required|email|max:255', 'requestId' => 'required|uuid', 'resendOf' => 'sometimes|uuid']);

        return DB::transaction(function () use ($request, $campaign, $notifier, $data) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $this->owner($request, $current);
            $actor = $this->activeUser($request->user()->id);
            $existing = CampaignTeamInvitation::where('request_id', $data['requestId'])->first();
            if ($existing) {
                abort_if($existing->recipient?->isAdministrative(), 422, 'Las cuentas administrativas no pueden integrar equipos de campaña.');
                abort_unless($existing->campaign_id === $current->id && $existing->invited_by === $actor->id
                    && mb_strtolower($existing->recipient->email) === $data['email'], 409, 'El identificador del envío ya se utilizó.');

                return Api::ok($existing->apiData());
            }
            $recipient = User::whereRaw('LOWER(email) = ?', [$data['email']])->lockForUpdate()->first();
            if (! $recipient || ! $recipient->is_active) {
                throw ValidationException::withMessages(['email' => 'Ingresa el correo de una cuenta registrada y activa.']);
            }
            if ($recipient->isAdministrative()) {
                throw ValidationException::withMessages(['email' => 'Las cuentas administrativas no pueden integrar equipos de campaña.']);
            }
            abort_if($recipient->id === $current->creator_id, 422, 'El propietario ya administra esta campaña.');
            abort_if(CampaignTeamMember::where('campaign_id', $current->id)->where('user_id', $recipient->id)->whereNull('removed_at')->exists(),
                409, 'Esta persona ya forma parte del equipo.');
            $recipientInvitations = CampaignTeamInvitation::where('campaign_id', $current->id)->where('recipient_id', $recipient->id);
            $previous = (clone $recipientInvitations)->where('status', 'pending')->where('expires_at', '>', now())->first()
                ?? $recipientInvitations->latest()->orderByDesc('id')->first();
            if (isset($data['resendOf'])) {
                abort_unless($previous?->id === $data['resendOf'], 409, 'La invitación cambió. Actualiza el equipo antes de reenviar.');
            }
            abort_if($previous?->effectiveStatus() === 'pending' && ! isset($data['resendOf']), 409, 'Ya hay una invitación pendiente para esta persona.');
            if ($previous?->effectiveStatus() === 'pending') {
                $previous->update(['status' => 'cancelled', 'responded_at' => now()]);
                $this->event($current, $actor, $recipient->id, 'cancelled', $previous->id);
            }
            $invitation = CampaignTeamInvitation::create([
                'campaign_id' => $current->id, 'recipient_id' => $recipient->id, 'invited_by' => $actor->id,
                'request_id' => $data['requestId'], 'status' => 'pending', 'expires_at' => now()->addDays(7),
            ]);
            $this->event($current, $actor, $recipient->id, $previous ? 'resent' : 'invited', $invitation->id);
            $notifier->send($recipient->id, 'campaign_team_invitation', 'Invitación a un equipo de campaña',
                'Te invitaron a colaborar en '.$current->title.'. Puedes responder desde Invitaciones.',
                $current->id, actionUrl: '/campaign-invitations',
                data: ['invitationId' => $invitation->id],
                deliveryContext: ['teamInvitationId' => $invitation->id]);

            return Api::ok($invitation->apiData(), 201);
        }, 3);
    }

    public function cancel(Request $request, Campaign $campaign, string $invitation)
    {
        return DB::transaction(function () use ($request, $campaign, $invitation) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $this->owner($request, $current);
            $actor = $this->activeUser($request->user()->id);
            $item = CampaignTeamInvitation::where('campaign_id', $current->id)->whereKey($invitation)->lockForUpdate()->firstOrFail();
            if ($item->status === 'cancelled') {
                return Api::ok($item->apiData());
            }
            abort_unless($item->effectiveStatus() === 'pending', 409, 'La invitación ya no está pendiente. Actualiza el equipo.');
            $item->update(['status' => 'cancelled', 'responded_at' => now()]);
            $this->event($current, $actor, $item->recipient_id, 'cancelled', $item->id);

            return Api::ok($item->apiData());
        }, 3);
    }

    public function remove(Request $request, Campaign $campaign, string $userId)
    {
        return DB::transaction(function () use ($request, $campaign, $userId) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $this->owner($request, $current);
            $actor = $this->activeUser($request->user()->id);
            $member = CampaignTeamMember::where('campaign_id', $current->id)->where('user_id', $userId)->lockForUpdate()->firstOrFail();
            if (! $member->removed_at) {
                $member->update(['removed_at' => now(), 'permissions' => CampaignTeamPermissions::DEFAULTS,
                    'permissions_version' => $member->permissions_version + 1]);
                $this->event($current, $actor, $userId, 'removed', $member->invitation_id);
            }

            return Api::ok();
        }, 3);
    }

    public function inbox(Request $request)
    {
        $query = CampaignTeamInvitation::where('recipient_id', $request->user()->id)
            ->with(['campaign', 'recipient', 'inviter'])->orderByDesc('created_at')->orderByDesc('id');

        return Api::ok(Api::page($query, $request, fn ($invitation) => $invitation->apiData()));
    }

    public function respond(Request $request, string $invitation)
    {
        $data = $request->validate(['decision' => 'required|in:accepted,rejected']);
        $item = CampaignTeamInvitation::whereKey($invitation)->where('recipient_id', $request->user()->id)->firstOrFail();

        return DB::transaction(function () use ($request, $item, $data) {
            $campaign = Campaign::whereKey($item->campaign_id)->lockForUpdate()->firstOrFail();
            $actor = $this->activeUser($request->user()->id);
            $current = CampaignTeamInvitation::whereKey($item->id)->lockForUpdate()->firstOrFail();
            if ($current->status === $data['decision']) {
                return Api::ok($current->apiData());
            }
            abort_unless($current->effectiveStatus() === 'pending', 409, 'Esta invitación ya no está disponible para responder.');
            abort_unless(User::whereKey($campaign->creator_id)->where('is_active', true)->exists(), 409, 'El propietario ya no tiene una cuenta activa.');
            if ($data['decision'] === 'accepted') {
                $member = CampaignTeamMember::firstOrNew(['campaign_id' => $campaign->id, 'user_id' => $actor->id]);
                $member->fill(['invitation_id' => $current->id, 'joined_at' => now(), 'removed_at' => null,
                    'permissions' => CampaignTeamPermissions::DEFAULTS,
                    'permissions_version' => $member->exists ? $member->permissions_version + 1 : 0])->save();
            }
            $current->update(['status' => $data['decision'], 'responded_at' => now()]);
            $this->event($campaign, $actor, $actor->id, $data['decision'], $current->id);

            return Api::ok($current->apiData());
        }, 3);
    }

    public function access(Request $request, Campaign $campaign)
    {
        abort_unless($campaign->creator_id === $request->user()->id
            || CampaignTeamMember::where('campaign_id', $campaign->id)->where('user_id', $request->user()->id)->whereNull('removed_at')->exists(),
            403, 'Ya no tienes acceso al equipo de esta campaña.');

        $permissions = CampaignTeamPermissions::forUser($request->user(), $campaign);

        return Api::ok([
            'campaign' => $campaign->only(['id', 'title', 'description', 'short_description', 'status', 'campaign_type', 'goal_amount', 'currency', 'end_date']),
            'ownerEmail' => $campaign->creator?->email,
            'permissions' => $permissions,
            'capabilities' => collect($permissions)->map(fn ($allowed, $permission) => $allowed
                && ($campaign->creator_id === $request->user()->id || CampaignTeamPermissions::writable($campaign, $permission)))->all(),
        ]);
    }

    public function permissions(Request $request, Campaign $campaign, string $userId)
    {
        $data = $request->validate(['permissions' => 'required|array:publishUpdates,manageMilestones,manageRewards',
            'permissions.publishUpdates' => 'required|boolean', 'permissions.manageMilestones' => 'required|boolean',
            'permissions.manageRewards' => 'required|boolean', 'expectedVersion' => 'required|integer|min:0']);

        return DB::transaction(function () use ($request, $campaign, $userId, $data) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            $this->owner($request, $current);
            $actor = $this->activeUser($request->user()->id);
            $member = CampaignTeamMember::where('campaign_id', $current->id)->where('user_id', $userId)->whereNull('removed_at')->lockForUpdate()->firstOrFail();
            $before = CampaignTeamPermissions::normalize($member->permissions);
            $after = CampaignTeamPermissions::normalize(array_map(fn ($value) => (bool) $value, $data['permissions']));
            if ($before !== $after) {
                abort_unless($member->permissions_version === (int) $data['expectedVersion'], 409, 'Los permisos cambiaron. Actualiza el equipo antes de guardar.');
                $member->update(['permissions' => $after, 'permissions_version' => $member->permissions_version + 1]);
                CampaignTeamEvent::create(['campaign_id' => $current->id, 'actor_id' => $actor->id, 'recipient_id' => $userId,
                    'action' => 'permissions_changed', 'entity_type' => 'member', 'entity_id' => $member->id,
                    'details' => ['before' => $before, 'after' => $after]]);
            }

            return Api::ok(['permissions' => CampaignTeamPermissions::normalize($member->permissions), 'permissionsVersion' => $member->permissions_version]);
        }, 3);
    }

    public function shared(Request $request)
    {
        $query = Campaign::whereHas('teamMembers', fn ($query) => $query->where('user_id', $request->user()->id)->whereNull('removed_at'))
            ->where('creator_id', '!=', $request->user()->id)->orderByDesc('created_at')->orderBy('id');

        return Api::ok(Api::page($query, $request, fn ($campaign) => $campaign->only(['id', 'title', 'short_description', 'status', 'campaign_type'])));
    }
}
