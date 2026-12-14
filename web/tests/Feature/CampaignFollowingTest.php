<?php

namespace Tests\Feature;

use App\Jobs\SendActivityEmail;
use App\Models\ActivityEmailDelivery;
use App\Models\Campaign;
use App\Models\CampaignFollow;
use App\Models\CampaignUpdate;
use App\Models\Category;
use App\Models\Investment;
use App\Models\Notification;
use App\Models\User;
use App\Services\ActivityMailChannel;
use App\Services\CampaignFollowing;
use App\Services\Notifier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Mockery;
use Tests\TestCase;

class CampaignFollowingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
        $this->travelTo(now()->startOfMinute());
        config(['activity_mail.enabled' => true, 'activity_mail.connection' => 'database', 'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => '127.0.0.1', 'mail.from.address' => 'sender@example.test']);
        Queue::fake([SendActivityEmail::class]);
    }

    private function campaign(): Campaign
    {
        return Campaign::create(['creator_id' => User::factory()->create()->id,
            'category_id' => Category::first()->id, 'title' => 'Campaña seguida', 'slug' => (string) Str::uuid(),
            'campaign_type' => 'donation', 'status' => 'published', 'goal_amount' => 1000,
            'end_date' => now()->addDay()])->fresh();
    }

    private function follow(User $user, Campaign $campaign, array $preferences = []): CampaignFollow
    {
        return CampaignFollow::create(['user_id' => $user->id, 'campaign_id' => $campaign->id,
            'following' => true, 'updates' => true, 'closing_reminder' => true, ...$preferences]);
    }

    private function login(User $user): static
    {
        Auth::forgetGuards();
        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    public function test_follow_preferences_are_explicit_account_scoped_and_independent_of_saves_and_donations(): void
    {
        $campaign = $this->campaign();
        $path = '/api/v1/users/me/campaign-follows/'.$campaign->id;
        $first = User::factory()->create();
        $second = User::factory()->create();
        $this->getJson($path)->assertUnauthorized();
        $this->login($first)->getJson($path)->assertJsonPath('data.following', false);
        $preferences = ['following' => true, 'updates' => false, 'closingReminder' => true];
        $this->putJson($path, $preferences)->assertOk()->assertJsonPath('data.updates', false);
        $this->putJson($path, $preferences)->assertOk();
        $this->assertDatabaseCount('campaign_follows', 1);
        $this->assertDatabaseCount('saved_campaigns', 0);
        $this->assertDatabaseCount('investments', 0);
        $this->login($second)->getJson($path)->assertJsonPath('data.following', false);
        $this->putJson($path, ['following' => true, 'updates' => 'bad', 'closingReminder' => true])->assertUnprocessable();
        $campaign->update(['status' => 'suspended']);
        $this->putJson($path, $preferences)->assertNotFound();
        $this->login($first)->putJson($path, [...$preferences, 'following' => false])->assertOk()->assertJsonPath('data.following', false);
        $this->getJson($path)->assertJsonPath('data.canFollow', false);
    }

    public function test_public_updates_reach_followers_and_donors_once_per_channel_and_respect_preferences(): void
    {
        $campaign = $this->campaign();
        $both = User::factory()->create();
        $follower = User::factory()->create();
        $muted = User::factory()->create(['notification_preferences' => ['milestoneUpdates' => false]]);
        $quiet = User::factory()->create();
        foreach ([$both, $follower, $muted] as $user) {
            $this->follow($user, $campaign);
        }
        $this->follow($quiet, $campaign, ['updates' => false]);
        Investment::create(['campaign_id' => $campaign->id, 'investor_id' => $both->id, 'amount' => 10, 'status' => 'completed']);
        $update = CampaignUpdate::create(['campaign_id' => $campaign->id, 'author_id' => $campaign->creator_id,
            'title' => 'Avance público', 'content' => 'Contenido público', 'is_public' => true]);
        app(Notifier::class)->campaignUpdatePublished($campaign, $update);
        app(Notifier::class)->campaignUpdatePublished($campaign, $update);
        $this->assertSame(2, Notification::where('type_code', 'campaign_update')->count());
        $this->assertSame(2, ActivityEmailDelivery::where('type_code', 'campaign_update')->count());
        $destination = '/campaign/'.$campaign->id.'?tab=actualizaciones&section=bitacora';
        $this->assertSame([$destination], Notification::where('type_code', 'campaign_update')->distinct()->pluck('action_url')->all());
        $this->assertSame([$destination], ActivityEmailDelivery::where('type_code', 'campaign_update')->distinct()->pluck('action_url')->all());
        foreach ([$both, $follower] as $user) {
            $this->assertSame(1, Notification::where('user_id', $user->id)->count());
        }
        Notification::query()->delete();
        app(Notifier::class)->campaignUpdatePublished($campaign, $update);
        $this->assertDatabaseCount('notifications', 0);
        $this->assertDatabaseCount('activity_email_deliveries', 2);
        $private = $update->replicate();
        $private->is_public = false;
        $private->save();
        $this->assertSame(0, app(Notifier::class)->campaignUpdatePublished($campaign, $private));
    }

    public function test_reminders_are_idempotent_and_pending_mail_rechecks_date_status_and_follow_preferences(): void
    {
        $campaign = $this->campaign();
        $user = User::factory()->create();
        $follow = $this->follow($user, $campaign);
        $this->artisan('campaigns:remind-followers')->assertSuccessful();
        $this->artisan('campaigns:remind-followers')->assertSuccessful();
        $this->assertSame(1, Notification::where('type_code', 'campaign_closing_reminder')->count());
        $delivery = ActivityEmailDelivery::sole();
        $this->assertSame($campaign->end_date->toIso8601String(), $delivery->delivery_context['closingAt']);
        $campaign->update(['end_date' => now()->addDays(2)]);
        $channel = Mockery::mock(ActivityMailChannel::class);
        $channel->shouldReceive('status')->andReturn(['available' => true]);
        $channel->shouldNotReceive('connect');
        (new SendActivityEmail($delivery->id))->handle($channel);
        $this->assertSame('skipped', $delivery->fresh()->status);
        $this->artisan('campaigns:remind-followers')->assertSuccessful();
        $this->assertDatabaseCount('activity_email_deliveries', 1);
        $campaign->update(['end_date' => now()->addHours(23)]);
        $this->artisan('campaigns:remind-followers')->assertSuccessful();
        $second = ActivityEmailDelivery::whereKeyNot($delivery->id)->sole();
        $follow->update(['following' => false]);
        (new SendActivityEmail($second->id))->handle($channel);
        $this->assertSame('skipped', $second->fresh()->status);
        $follow->update(['following' => true]);
        $campaign->update(['end_date' => now()->addHours(22)]);
        $this->artisan('campaigns:remind-followers')->assertSuccessful();
        $third = ActivityEmailDelivery::where('status', 'pending')->sole();
        $campaign->update(['status' => 'funded']);
        (new SendActivityEmail($third->id))->handle($channel);
        $this->assertSame('skipped', $third->fresh()->status);
        $this->artisan('campaigns:remind-followers')->assertSuccessful();
        $this->assertDatabaseCount('activity_email_deliveries', 3);
    }

    public function test_reminders_exclude_expired_closed_unsupported_opted_out_and_globally_muted_cases(): void
    {
        $campaign = $this->campaign();
        $user = User::factory()->create();
        $follow = $this->follow($user, $campaign);
        $service = app(CampaignFollowing::class);
        foreach ([
            ['end_date' => now()->addHours(25)], ['end_date' => now()], ['end_date' => null],
            ['status' => 'completed'], ['status' => 'suspended'], ['campaign_type' => 'equity'],
        ] as $changes) {
            $campaign->update(['end_date' => now()->addDay(), 'status' => 'published', 'campaign_type' => 'donation', ...$changes]);
            $this->assertSame(0, $service->remind($campaign));
        }
        $campaign->update(['end_date' => now()->addDay(), 'status' => 'published', 'campaign_type' => 'donation']);
        $follow->update(['closing_reminder' => false]);
        $this->assertSame(0, $service->remind($campaign));
        $follow->update(['closing_reminder' => true]);
        $user->update(['notification_preferences' => ['inAppEnabled' => false, 'emailEnabled' => false]]);
        $service->remind($campaign);
        $this->assertDatabaseCount('notifications', 0);
        $this->assertDatabaseCount('activity_email_deliveries', 0);
    }

    public function test_failed_transaction_rolls_back_event_and_notices_so_retry_can_recover(): void
    {
        $campaign = $this->campaign();
        $this->follow(User::factory()->create(), $campaign);
        $service = app(CampaignFollowing::class);
        try {
            DB::transaction(function () use ($service, $campaign) {
                $service->remind($campaign);
                throw new \RuntimeException('Rollback');
            });
        } catch (\RuntimeException $error) {
            $this->assertSame('Rollback', $error->getMessage());
        }
        $this->assertDatabaseCount('campaign_notice_events', 0);
        $this->assertDatabaseCount('notifications', 0);
        $this->assertDatabaseCount('activity_email_deliveries', 0);
        $this->assertSame(1, $service->remind($campaign));
        $this->assertDatabaseCount('campaign_notice_events', 1);
    }
}
