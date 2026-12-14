<?php

namespace Tests\Feature;

use App\Models\Notification;
use App\Models\Campaign;
use App\Models\User;
use App\Support\NotificationDestination;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class NotificationDestinationTest extends TestCase
{
    use RefreshDatabase;

    public function test_progress_notices_open_the_matching_section_including_historical_destinations(): void
    {
        foreach (['campaign_update' => 'bitacora', 'milestone_completed' => 'hitos'] as $code => $section) {
            $expected = '/campaign/campaign-123?tab=actualizaciones&section='.$section;
            $this->assertSame($expected, NotificationDestination::campaignUrl('campaign-123', $code));
            foreach ([null, '/campaign/campaign-123', '/entrepreneur/campaigns/campaign-123', '/entrepreneur/campaigns'] as $url) {
                $notice = new Notification(['type_code' => $code, 'reference_type' => 'campaign',
                    'reference_id' => 'campaign-123', 'action_url' => $url]);
                $notice->setRelation('campaign', null);
                $this->assertSame($expected, NotificationDestination::forNotification($notice));
            }
        }
    }

    public function test_historical_and_current_destinations_are_resolved_without_guessing_from_titles(): void
    {
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        foreach ([
            ['/entrepreneur/campaigns/campaign-123', 'investment', '/campaign/campaign-123'],
            ['/entrepreneur/campaigns/', 'campaign', '/campaign/campaign-456'],
            ['/entrepreneur/campaigns/', 'investment', '/entrepreneur-campaigns'],
            ['/investor/investments', 'investment', '/dashboard?tab=contributions'],
            [null, 'campaign', '/campaign/campaign-456'],
            ['/campaign/campaign-123?tab=updates#news', 'campaign', '/campaign/campaign-123?tab=updates#news'],
            ['/chat/conversation-123', 'conversation', '/chat/conversation-123'],
            ['/campaign-invitations', null, '/campaign-invitations'],
            ['/campaign-team/campaign-123', 'campaign', '/campaign-team/campaign-123'],
            ['/admin/campaigns/review', null, '/admin/campaigns/review'],
            ['/removed-route', null, null],
            ['https://example.test/campaign/x', null, null],
            ['//example.test/campaign/x', null, null],
            [null, 'investment', null],
        ] as [$url, $referenceType, $expected]) {
            $notice = new Notification(['action_url' => $url, 'reference_type' => $referenceType,
                'reference_id' => 'campaign-456', 'title' => 'Unrelated title']);
            $notice->setRelation('campaign', null);
            $this->assertSame($expected, NotificationDestination::forNotification($notice), (string) $url);
        }
    }

    public function test_list_detail_and_read_return_the_same_destination_without_rewriting_stored_history(): void
    {
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
        $user = User::create(['email' => Str::uuid().'@example.test'])->fresh();
        $user->assignRole('entrepreneur');
        $notice = Notification::create(['user_id' => $user->id, 'type_code' => 'investment_received',
            'title' => 'Recibiste una inversión', 'body' => 'Detalle',
            'action_url' => '/entrepreneur/campaigns/campaign-123', 'is_read' => false]);
        $this->withHeader('Authorization', 'Bearer '.$user->createToken('test')->plainTextToken);
        foreach (['/api/v1/notifications', '/api/v1/notifications/me'] as $route) {
            $this->getJson($route)->assertOk()->assertJsonPath('data.notifications.0.actionUrl', '/campaign/campaign-123');
        }
        $this->getJson('/api/v1/notifications/'.$notice->id)->assertOk()->assertJsonPath('data.actionUrl', '/campaign/campaign-123');
        $this->patchJson('/api/v1/notifications/'.$notice->id.'/read')->assertOk()->assertJsonPath('data.actionUrl', '/campaign/campaign-123');
        $this->assertSame('/entrepreneur/campaigns/campaign-123', $notice->fresh()->action_url);
    }

    public function test_only_the_owner_receives_a_management_link_for_an_unpublished_campaign(): void
    {
        $campaign = new Campaign(['id' => 'campaign-123', 'creator_id' => 'owner', 'status' => 'approved']);
        $campaign->id = 'campaign-123';
        $notice = new Notification(['user_id' => 'owner', 'reference_type' => 'campaign',
            'reference_id' => 'campaign-123', 'action_url' => '/campaign/campaign-123']);
        $notice->setRelation('campaign', $campaign);
        $this->assertSame('/entrepreneur-campaigns?campaignId=campaign-123', NotificationDestination::forNotification($notice));
        $notice->user_id = 'other-user';
        $this->assertSame('/campaign/campaign-123', NotificationDestination::forNotification($notice));
        $notice->user_id = 'owner';
        $campaign->status = 'published';
        $this->assertSame('/campaign/campaign-123', NotificationDestination::forNotification($notice));
    }
}
