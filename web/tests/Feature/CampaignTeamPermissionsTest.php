<?php

namespace Tests\Feature;

use App\Models\{Campaign, CampaignTeamEvent, CampaignTeamMember, CampaignUpdate, Category, Investment, RewardClaim, User};
use App\Services\CampaignTeamPermissions;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\{Auth, DB, Storage};
use Illuminate\Support\Str;
use Tests\TestCase;

class CampaignTeamPermissionsTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;
    private User $member;
    private Campaign $campaign;
    private CampaignTeamMember $membership;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
        Storage::fake('local');
        Storage::fake('public');
        $this->owner = User::factory()->create();
        $this->owner->assignRole('entrepreneur');
        $this->member = User::factory()->create();
        $this->member->assignRole('investor');
        $this->campaign = Campaign::create(['creator_id' => $this->owner->id, 'category_id' => Category::first()->id,
            'title' => 'Delegated campaign', 'slug' => (string) Str::uuid(), 'status' => 'published', 'goal_amount' => 1000, 'campaign_type' => 'donation']);
        $this->membership = CampaignTeamMember::create(['campaign_id' => $this->campaign->id, 'user_id' => $this->member->id, 'joined_at' => now()]);
    }

    private function login(User $user): static
    {
        Auth::forgetGuards();
        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    private function path(string $suffix): string
    {
        return '/api/v1/campaigns/'.$this->campaign->id.'/'.$suffix;
    }

    private function grant(array $permissions): void
    {
        $this->membership->update(['permissions' => [...CampaignTeamPermissions::DEFAULTS, ...$permissions]]);
    }

    public function test_permissions_default_to_denied_and_only_owner_can_grant_with_versioned_idempotent_retries(): void
    {
        $path = $this->path('team/members/'.$this->member->id.'/permissions');
        $payload = ['permissions' => [...CampaignTeamPermissions::DEFAULTS, 'publishUpdates' => true], 'expectedVersion' => 0];
        $this->login($this->member)->getJson($this->path('team-access'))->assertOk()->assertJsonPath('data.permissions', CampaignTeamPermissions::DEFAULTS);
        $this->patchJson($path, $payload)->assertForbidden();
        $this->getJson($this->path('collaboration/updates'))->assertForbidden();
        $this->login($this->owner)->patchJson($path, $payload)->assertOk()->assertJsonPath('data.permissionsVersion', 1);
        $this->patchJson($path, $payload)->assertOk()->assertJsonPath('data.permissionsVersion', 1);
        $this->assertSame(1, CampaignTeamEvent::where('action', 'permissions_changed')->count());
        $payload['permissions']['manageMilestones'] = true;
        $this->patchJson($path, $payload)->assertConflict();
        $this->patchJson($path, [...$payload, 'expectedVersion' => 1])->assertOk()->assertJsonPath('data.permissionsVersion', 2);
        $this->login($this->member)->getJson($this->path('collaboration/updates'))->assertOk();
        $this->getJson($this->path('collaboration/milestones'))->assertOk();
        $this->getJson($this->path('rewards/claims'))->assertForbidden();
        $this->getJson($this->path('team'))->assertForbidden();
        $this->member->assignRole('entrepreneur');
        $this->patchJson('/api/v1/entrepreneurs/me/campaigns/'.$this->campaign->id, ['title' => 'Unauthorized edit'])->assertForbidden();
        $this->deleteJson('/api/v1/entrepreneurs/me/campaigns/'.$this->campaign->id)->assertForbidden();
    }

    public function test_shared_list_contains_only_active_memberships_and_removal_revokes_every_permission(): void
    {
        $other = Campaign::create(['creator_id' => $this->owner->id, 'category_id' => Category::first()->id,
            'title' => 'Other', 'slug' => (string) Str::uuid(), 'status' => 'draft', 'goal_amount' => 100]);
        $this->grant(array_fill_keys(array_keys(CampaignTeamPermissions::DEFAULTS), true));
        $this->login($this->member)->getJson('/api/v1/users/me/shared-campaigns?limit=1')->assertOk()
            ->assertJsonPath('data.meta.totalItems', 1)->assertJsonPath('data.data.0.id', $this->campaign->id);
        $this->getJson('/api/v1/campaigns/'.$other->id.'/team-access')->assertForbidden();
        $this->login($this->owner)->deleteJson($this->path('team/members/'.$this->member->id))->assertOk();
        $this->assertSame(CampaignTeamPermissions::DEFAULTS, $this->membership->fresh()->permissions);
        $this->login($this->member)->getJson('/api/v1/users/me/shared-campaigns')->assertJsonCount(0, 'data.data');
        $this->getJson($this->path('team-access'))->assertForbidden();
        foreach (['collaboration/updates', 'collaboration/milestones', 'rewards/claims'] as $route) $this->getJson($this->path($route))->assertForbidden();
    }

    public function test_delegated_updates_persist_actor_and_retries_do_not_duplicate_content_or_audit(): void
    {
        $this->grant(['publishUpdates' => true]);
        $payload = ['clientId' => (string) Str::uuid(), 'title' => 'Team progress', 'content' => 'Confirmed progress from a collaborator', 'isPublic' => true];
        $path = $this->path('collaboration/updates');
        $this->login($this->member)->postJson($path, $payload)->assertCreated()->assertJsonMissingPath('data.requestFingerprint');
        $this->postJson($path, $payload)->assertCreated()->assertJsonPath('data.id', $payload['clientId']);
        $this->assertSame(1, CampaignUpdate::count());
        $this->assertSame($this->member->id, CampaignUpdate::sole()->author_id);
        $event = CampaignTeamEvent::where('action', 'update_published')->sole();
        $this->assertSame($this->member->id, $event->actor_id);
        $this->assertSame($payload['clientId'], $event->entity_id);
        $this->postJson($path, [...$payload, 'content' => 'Different content'])->assertConflict();
        $this->grant([]);
        $this->postJson($path, $payload)->assertForbidden();
        $this->assertSame(1, CampaignUpdate::count());
    }

    public function test_milestones_and_private_evidence_require_their_independent_current_permission(): void
    {
        $this->campaign->update(['status' => 'draft']);
        $this->grant(['manageMilestones' => true]);
        $path = $this->path('collaboration/milestones');
        $payload = ['clientId' => (string) Str::uuid(), 'title' => 'Delegated milestone'];
        $id = $this->login($this->member)->postJson($path, $payload)->assertCreated()->json('data.id');
        $this->postJson($path, $payload)->assertCreated();
        $this->assertSame(1, CampaignTeamEvent::where('action', 'milestone_created')->count());
        $this->patchJson($path.'/'.$id, ['status' => 'in_progress', 'progressPercentage' => 25])->assertOk();
        $response = $this->post($path.'/'.$id.'/evidence', ['file' => UploadedFile::fake()->create('evidence.pdf', 5, 'application/pdf'),
            'title' => 'Private evidence', 'uploadId' => (string) Str::uuid()], ['Accept' => 'application/json'])->assertOk();
        $url = $response->json('data.evidenceUrls.0.url');
        $this->get($url)->assertOk();
        $this->getJson($this->path('collaboration/updates'))->assertForbidden();
        $this->postJson($this->path('collaboration/updates'), ['title' => 'Invalid', 'content' => 'Not permitted'])->assertForbidden();
        $this->grant([]);
        $this->patchJson($path.'/'.$id, ['title' => 'Should not persist'])->assertForbidden();
        $this->deleteJson($path.'/'.$id)->assertForbidden();
        $this->get($url)->assertNotFound();
        $this->assertDatabaseHas('campaign_milestones', ['id' => $id, 'title' => 'Delegated milestone']);
    }

    public function test_campaign_state_restricts_delegated_writes_without_changing_owner_access(): void
    {
        $this->grant(array_fill_keys(array_keys(CampaignTeamPermissions::DEFAULTS), true));
        $this->campaign->update(['status' => 'suspended']);
        $this->login($this->member)->getJson($this->path('team-access'))->assertOk()->assertJsonPath('data.capabilities', CampaignTeamPermissions::DEFAULTS);
        $this->postJson($this->path('collaboration/updates'), ['title' => 'Blocked', 'content' => 'Blocked content'])->assertUnprocessable();
        $this->postJson($this->path('collaboration/milestones'), ['title' => 'Blocked milestone'])->assertUnprocessable();
        $this->login($this->owner)->postJson($this->path('collaboration/milestones'), ['title' => 'Owner milestone'])->assertCreated();
    }

    public function test_private_update_attachments_check_current_task_permissions_and_milestone_context(): void
    {
        $this->campaign->update(['status' => 'draft']);
        $response = $this->login($this->owner)->post('/api/v1/entrepreneurs/me/campaigns/'.$this->campaign->id.'/updates', [
            'title' => 'Private report', 'content' => 'Reserved team report', 'isPublic' => '0',
            'file' => UploadedFile::fake()->create('report.pdf', 5, 'application/pdf'),
        ], ['Accept' => 'application/json'])->assertCreated();
        $url = $response->json('data.attachments.0.url');
        $update = CampaignUpdate::findOrFail($response->json('data.id'));
        $this->login($this->member)->getJson($url)->assertForbidden();
        $this->grant(['publishUpdates' => true]);
        $this->get($url)->assertOk();
        $this->grant(['manageMilestones' => true]);
        $this->getJson($url)->assertForbidden();
        $milestone = $this->campaign->milestones()->create(['title' => 'Report milestone', 'status' => 'pending', 'sort_order' => 0]);
        $update->update(['milestone_id' => $milestone->id]);
        $this->get($url)->assertOk();
        $this->grant([]);
        $this->getJson($url)->assertForbidden();
    }

    public function test_removed_members_rejoin_without_old_permissions_and_cannot_replay_a_stale_grant(): void
    {
        $this->grant(['manageMilestones' => true]);
        $this->login($this->owner)->deleteJson($this->path('team/members/'.$this->member->id))->assertOk();
        $invite = $this->postJson($this->path('team/invitations'), ['email' => $this->member->email, 'requestId' => (string) Str::uuid()])->assertCreated()->json('data.id');
        $this->login($this->member)->postJson('/api/v1/users/me/campaign-invitations/'.$invite.'/response', ['decision' => 'accepted'])->assertOk();
        $this->assertSame(CampaignTeamPermissions::DEFAULTS, $this->membership->fresh()->permissions);
        $this->getJson($this->path('collaboration/milestones'))->assertForbidden();
        $this->login($this->owner)->patchJson($this->path('team/members/'.$this->member->id.'/permissions'), [
            'expectedVersion' => 0, 'permissions' => [...CampaignTeamPermissions::DEFAULTS, 'manageMilestones' => true],
        ])->assertConflict();
    }

    public function test_delegation_never_exposes_another_campaigns_resources_or_private_finance(): void
    {
        $this->grant(array_fill_keys(array_keys(CampaignTeamPermissions::DEFAULTS), true));
        $other = $this->campaign->replicate();
        $other->slug = (string) Str::uuid();
        $other->save();
        $milestone = $other->milestones()->create(['title' => 'Other campaign milestone', 'status' => 'pending', 'progress_percentage' => 0, 'sort_order' => 0]);
        $this->login($this->member)->getJson($this->path('collaboration/milestones/'.$milestone->id))->assertNotFound();
        $this->patchJson($this->path('collaboration/milestones/'.$milestone->id), ['title' => 'Forbidden edit'])->assertNotFound();
        $this->deleteJson($this->path('collaboration/milestones/'.$milestone->id))->assertNotFound();
        $this->getJson('/api/v1/entrepreneurs/me/campaigns/'.$this->campaign->id.'/financial-movements')->assertForbidden();
        $this->member->update(['is_active' => false]);
        $this->postJson($this->path('collaboration/milestones'), ['title' => 'Inactive member'])->assertForbidden();
    }

    public function test_reward_delegation_updates_delivery_and_incidents_but_never_reward_definitions(): void
    {
        $this->grant(['manageRewards' => true]);
        $reward = $this->campaign->rewards()->create(['title' => 'Benefit', 'min_percentage' => 1, 'max_percentage' => 100]);
        $investment = Investment::create(['campaign_id' => $this->campaign->id, 'investor_id' => $this->member->id,
            'amount' => 100, 'status' => 'completed', 'reward_tier_id' => $reward->id]);
        $claim = RewardClaim::create(['investment_id' => $investment->id, 'status' => 'pending']);
        $path = $this->path('rewards/claims/'.$claim->id);
        $this->login($this->member)->getJson($this->path('rewards/claims'))->assertOk();
        $this->patchJson($path, ['status' => 'processing'])->assertOk();
        $this->patchJson($path, ['status' => 'shipped', 'trackingNumber' => 'TEAM-123'])->assertOk();
        $incident = $claim->incidents()->create(['reported_by' => $this->member->id, 'previous_claim_status' => 'shipped', 'description' => 'Delivery issue', 'status' => 'open']);
        $claim->update(['status' => 'issue_reported']);
        $this->patchJson($path.'/incidents/'.$incident->id, ['resolution' => 'Delivery issue resolved'])->assertOk();
        $this->assertSame($this->member->id, $incident->fresh()->resolved_by);
        $this->assertSame($this->member->id, CampaignTeamEvent::where('action', 'reward_incident_resolved')->sole()->actor_id);
        $this->postJson($this->path('rewards'), ['title' => 'Unauthorized tier'])->assertForbidden();
        $this->assertSame(2, CampaignTeamEvent::where('action', 'reward_delivery_updated')->where('actor_id', $this->member->id)->count());
        $this->grant([]);
        $this->patchJson($path, ['status' => 'delivered'])->assertForbidden();
        $this->assertSame('shipped', $claim->fresh()->status);
    }
}
