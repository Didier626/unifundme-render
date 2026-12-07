<?php

namespace Tests\Feature;

use App\Jobs\SendActivityEmail;
use App\Models\ActivityEmailDelivery;
use App\Models\Campaign;
use App\Models\CampaignTeamEvent;
use App\Models\CampaignTeamInvitation;
use App\Models\CampaignTeamMember;
use App\Models\Category;
use App\Models\User;
use App\Services\ActivityMailChannel;
use App\Services\Notifier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Mockery;
use Tests\TestCase;

class CampaignTeamsTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;
    private User $recipient;
    private Campaign $campaign;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
        $this->travelTo(now()->startOfMinute());
        $this->owner = User::factory()->create();
        $this->owner->assignRole('entrepreneur');
        $this->recipient = User::factory()->create(['email' => 'collaborator@example.test']);
        $this->recipient->assignRole('investor');
        $this->campaign = Campaign::create(['creator_id' => $this->owner->id, 'category_id' => Category::first()->id,
            'title' => 'Private team proposal', 'description' => 'PRIVATE DRAFT DESCRIPTION', 'slug' => (string) Str::uuid(),
            'status' => 'draft', 'campaign_type' => 'donation', 'goal_amount' => 1000]);
        config(['activity_mail.enabled' => true, 'activity_mail.connection' => 'database', 'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => '127.0.0.1', 'mail.from.address' => 'sender@example.test']);
        Queue::fake([SendActivityEmail::class]);
    }

    private function login(User $user): static
    {
        Auth::forgetGuards();
        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    private function base(): string
    {
        return '/api/v1/campaigns/'.$this->campaign->id.'/team';
    }

    private function invite(): string
    {
        return $this->login($this->owner)->postJson($this->base().'/invitations', [
            'email' => $this->recipient->email, 'requestId' => (string) Str::uuid(),
        ])->assertCreated()->json('data.id');
    }

    private function respond(string $id, string $decision = 'accepted')
    {
        return $this->postJson('/api/v1/users/me/campaign-invitations/'.$id.'/response', ['decision' => $decision]);
    }

    public function test_owner_invites_registered_active_accounts_with_idempotent_delivery_and_auditing(): void
    {
        $this->getJson($this->base())->assertUnauthorized();
        $requestId = (string) Str::uuid();
        $payload = ['email' => '  COLLABORATOR@example.test  ', 'requestId' => $requestId];
        $id = $this->login($this->owner)->postJson($this->base().'/invitations', $payload)
            ->assertCreated()->assertJsonPath('data.status', 'pending')->json('data.id');
        $this->postJson($this->base().'/invitations', $payload)->assertOk()->assertJsonPath('data.id', $id);
        $this->assertDatabaseCount('campaign_team_invitations', 1);
        $this->assertDatabaseCount('campaign_team_events', 1);
        $this->assertDatabaseCount('notifications', 1);
        $this->assertDatabaseCount('activity_email_deliveries', 1);
        $this->assertTrue(CampaignTeamInvitation::findOrFail($id)->expires_at->equalTo(now()->addDays(7)));
        $this->assertSame($this->owner->id, CampaignTeamEvent::sole()->actor_id);
        $this->postJson($this->base().'/invitations', [...$payload, 'requestId' => (string) Str::uuid()])->assertConflict();
        foreach ([$this->owner->email, 'missing@example.test'] as $email) {
            $this->postJson($this->base().'/invitations', ['email' => $email, 'requestId' => (string) Str::uuid()])->assertUnprocessable();
        }
        $inactive = User::factory()->create(['is_active' => false]);
        $this->postJson($this->base().'/invitations', ['email' => $inactive->email, 'requestId' => (string) Str::uuid()])->assertUnprocessable();
        $this->login($this->recipient)->postJson($this->base().'/invitations', $payload)->assertForbidden();
        $this->getJson('/api/v1/users/me/campaign-invitations')->assertJsonCount(1, 'data.data');
        $this->assertDatabaseCount('campaign_team_members', 0);
    }

    public function test_acceptance_grants_only_team_read_access_and_removal_cannot_be_undone_by_replaying_acceptance(): void
    {
        $id = $this->invite();
        $access = '/api/v1/campaigns/'.$this->campaign->id.'/team-access';
        $other = User::factory()->create();
        $this->login($other)->getJson('/api/v1/users/me/campaign-invitations')->assertJsonCount(0, 'data.data');
        $this->respond($id)->assertNotFound();
        $this->login($this->recipient)->getJson($access)->assertForbidden();
        $this->respond($id)->assertOk()->assertJsonPath('data.canRead', true);
        $this->respond($id)->assertOk();
        $this->assertDatabaseCount('campaign_team_members', 1);
        $this->assertSame(1, CampaignTeamEvent::where('action', 'accepted')->count());
        $this->getJson($access)->assertOk()->assertJsonPath('data.campaign.description', 'PRIVATE DRAFT DESCRIPTION');
        $this->getJson($this->base())->assertForbidden();
        $this->patchJson('/api/v1/entrepreneurs/me/campaigns/'.$this->campaign->id, ['title' => 'Intrusion'])->assertForbidden();
        $this->login($this->owner)->getJson($this->base())->assertJsonCount(1, 'data.members');
        $this->deleteJson($this->base().'/members/'.$this->recipient->id)->assertOk();
        $this->deleteJson($this->base().'/members/'.$this->recipient->id)->assertOk();
        $this->assertSame(1, CampaignTeamEvent::where('action', 'removed')->count());
        $this->login($this->recipient)->getJson($access)->assertForbidden();
        $this->respond($id)->assertOk()->assertJsonPath('data.canRead', false);
        $this->getJson($access)->assertForbidden();
        $this->assertNotNull(CampaignTeamMember::sole()->removed_at);
        $this->campaign->delete();
        $this->assertDatabaseCount('campaign_team_members', 0);
        $this->assertDatabaseCount('campaign_team_invitations', 0);
    }

    public function test_expired_cancelled_and_rejected_invitations_require_a_new_invitation_to_join(): void
    {
        $expired = $this->invite();
        $this->travel(7)->days();
        $this->login($this->recipient)->getJson('/api/v1/users/me/campaign-invitations')
            ->assertJsonPath('data.data.0.status', 'expired');
        $this->respond($expired)->assertConflict();
        $cancelled = $this->invite();
        $this->postJson($this->base().'/invitations/'.$cancelled.'/cancel')->assertOk();
        $this->postJson($this->base().'/invitations/'.$cancelled.'/cancel')->assertOk();
        $this->assertSame(1, CampaignTeamEvent::where('action', 'cancelled')->count());
        $this->login($this->recipient);
        $this->respond($cancelled)->assertConflict();
        $rejected = $this->invite();
        $this->login($this->recipient);
        $this->respond($rejected, 'rejected')->assertOk();
        $this->respond($rejected, 'rejected')->assertOk();
        $this->respond($rejected)->assertConflict();
        $accepted = $this->invite();
        $this->login($this->recipient);
        $this->respond($expired)->assertConflict();
        $this->respond($accepted)->assertOk();
        $this->assertSame(3, CampaignTeamEvent::where('action', 'resent')->count());
        $this->assertDatabaseCount('campaign_team_members', 1);
    }

    public function test_pending_invitation_mail_is_skipped_after_cancellation_or_expiration(): void
    {
        $id = $this->invite();
        $this->postJson($this->base().'/invitations/'.$id.'/cancel')->assertOk();
        $channel = Mockery::mock(ActivityMailChannel::class);
        $channel->shouldReceive('status')->andReturn(['available' => true]);
        $channel->shouldNotReceive('connect');
        $delivery = ActivityEmailDelivery::sole();
        (new SendActivityEmail($delivery->id))->handle($channel);
        $this->assertSame('skipped', $delivery->fresh()->status);
        $this->invite();
        $pending = ActivityEmailDelivery::where('status', 'pending')->sole();
        $this->travel(8)->days();
        (new SendActivityEmail($pending->id))->handle($channel);
        $this->assertSame('skipped', $pending->fresh()->status);
    }

    public function test_resending_a_pending_invitation_invalidates_the_old_one_without_duplicate_pending_memberships(): void
    {
        $id = $this->invite();
        $payload = ['email' => $this->recipient->email, 'requestId' => (string) Str::uuid(), 'resendOf' => $id];
        $next = $this->postJson($this->base().'/invitations', $payload)->assertCreated()->json('data.id');
        $this->postJson($this->base().'/invitations', $payload)->assertOk()->assertJsonPath('data.id', $next);
        $this->assertSame('cancelled', CampaignTeamInvitation::findOrFail($id)->status);
        $this->assertSame(1, CampaignTeamInvitation::where('status', 'pending')->count());
        $this->assertDatabaseCount('activity_email_deliveries', 2);
        $this->login($this->recipient);
        $this->respond($id)->assertConflict();
        $this->respond($next)->assertOk();
        $this->assertSame($next, CampaignTeamMember::sole()->invitation_id);
    }

    public function test_notification_failure_rolls_back_invitation_and_audit_so_retry_is_safe(): void
    {
        $notifier = Mockery::mock(Notifier::class);
        $notifier->shouldReceive('send')->once()->andThrow(new \RuntimeException('Notification failure'));
        $this->app->instance(Notifier::class, $notifier);
        $this->withoutExceptionHandling();
        try {
            $this->invite();
            $this->fail('The operation should fail.');
        } catch (\RuntimeException $error) {
            $this->assertSame('Notification failure', $error->getMessage());
        }
        $this->assertDatabaseCount('campaign_team_invitations', 0);
        $this->assertDatabaseCount('campaign_team_events', 0);
        $this->app->forgetInstance(Notifier::class);
        $this->invite();
        $this->assertDatabaseCount('campaign_team_invitations', 1);
    }

    public function test_inbox_and_owner_pages_reach_all_invitations_without_cross_account_data(): void
    {
        for ($index = 0; $index < 13; $index++) {
            CampaignTeamInvitation::create(['campaign_id' => $this->campaign->id, 'recipient_id' => $this->recipient->id,
                'invited_by' => $this->owner->id, 'request_id' => (string) Str::uuid(),
                'status' => 'rejected', 'expires_at' => now()->addDays(7)]);
        }
        $this->login($this->recipient)->getJson('/api/v1/users/me/campaign-invitations?limit=12')
            ->assertJsonCount(12, 'data.data')->assertJsonPath('data.meta.totalPages', 2);
        $this->getJson('/api/v1/users/me/campaign-invitations?limit=12&page=2')->assertJsonCount(1, 'data.data');
        $this->login($this->owner)->getJson($this->base().'?limit=12&page=2')
            ->assertJsonCount(1, 'data.invitations.data')->assertJsonPath('data.invitations.meta.totalItems', 13);
    }
}
