<?php

namespace Tests\Feature;

use App\Models\Campaign;
use App\Models\Category;
use App\Models\SavedCampaign;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Tests\TestCase;

class SavedCampaignsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
    }

    private function campaign(string $status = 'published'): Campaign
    {
        return Campaign::create([
            'creator_id' => User::factory()->create()->id, 'category_id' => Category::first()->id,
            'title' => 'Proyecto guardado', 'slug' => (string) Str::uuid(), 'campaign_type' => 'donation',
            'status' => $status, 'goal_amount' => 1000,
        ]);
    }

    private function login(User $user): static
    {
        Auth::forgetGuards();
        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    private function path(?Campaign $campaign = null): string
    {
        return '/api/v1/users/me/saved-campaigns'.($campaign ? '/'.$campaign->id : '');
    }

    public function test_saving_and_removing_are_idempotent_persisted_and_private_to_each_account(): void
    {
        $campaign = $this->campaign();
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $this->getJson($this->path())->assertUnauthorized();
        $this->putJson($this->path($campaign))->assertUnauthorized();
        $this->login($owner)->putJson($this->path($campaign))->assertOk()->assertJsonPath('data.saved', true);
        $this->putJson($this->path($campaign))->assertOk();
        $this->assertDatabaseCount('saved_campaigns', 1);
        $this->getJson($this->path($campaign))->assertJsonPath('data.saved', true);
        $this->getJson($this->path())->assertJsonPath('data.meta.totalItems', 1);
        $this->login($other)->getJson($this->path($campaign))->assertJsonPath('data.saved', false);
        $this->getJson($this->path())->assertJsonPath('data.data', []);
        $this->deleteJson($this->path($campaign))->assertOk();
        $this->assertDatabaseCount('saved_campaigns', 1);
        $this->login($owner)->getJson($this->path($campaign))->assertJsonPath('data.saved', true);
        $this->deleteJson($this->path($campaign))->assertOk()->assertJsonPath('data.saved', false);
        $this->deleteJson($this->path($campaign))->assertOk();
        $this->assertDatabaseCount('saved_campaigns', 0);
    }

    public function test_private_and_missing_campaigns_cannot_be_saved_or_disclosed_in_the_list(): void
    {
        $user = User::factory()->create();
        $campaign = $this->campaign();
        $this->login($user)->putJson($this->path($campaign))->assertOk();
        $campaign->update(['status' => 'suspended', 'title' => 'Private title']);
        $this->putJson($this->path($campaign))->assertNotFound();
        $this->getJson($this->path())->assertOk()->assertJsonPath('data.data.0.campaign', null)
            ->assertDontSee('Private title');
        $campaign->delete();
        $this->getJson($this->path())->assertJsonPath('data.data.0.campaign', null);
        $this->deleteJson($this->path($campaign))->assertOk();
        $this->putJson($this->path($campaign))->assertNotFound();
        $this->getJson($this->path())->assertJsonPath('data.meta.totalItems', 0);
    }

    public function test_historical_campaigns_remain_readable_and_list_pages_are_stable(): void
    {
        $user = User::factory()->create();
        $campaign = $this->campaign('completed');
        $campaign->update(['published_at' => now()->subDay()]);
        $this->login($user)->putJson($this->path($campaign))->assertOk();
        $this->getJson($this->path())->assertJsonPath('data.data.0.campaign.status', 'completed');
        for ($index = 0; $index < 12; $index++) {
            SavedCampaign::create(['user_id' => $user->id, 'campaign_id' => (string) Str::uuid()]);
        }
        $first = $this->getJson($this->path().'?limit=12')->assertOk()->assertJsonCount(12, 'data.data')
            ->assertJsonPath('data.meta.totalItems', 13)->json('data.data');
        $second = $this->getJson($this->path().'?page=2&limit=12')->assertOk()->assertJsonCount(1, 'data.data')->json('data.data');
        $this->assertCount(13, array_unique(array_column([...$first, ...$second], 'campaignId')));
    }
}
