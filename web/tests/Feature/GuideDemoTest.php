<?php

namespace Tests\Feature;

use App\Models\{Campaign, CampaignUpdate, Category, EntrepreneurProfile, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class GuideDemoTest extends TestCase
{
    use RefreshDatabase;

    private function owner(): User
    {
        $this->seed();
        Storage::fake('local');
        $owner = User::factory()->create(['email_verified' => true]);
        $owner->assignRole('entrepreneur');
        EntrepreneurProfile::create(['user_id' => $owner->id, 'identity_verified' => true, 'kyc_status' => 'approved']);

        return $owner;
    }

    public function test_demo_supports_public_catalog_stories_documents_and_related_campaigns(): void
    {
        $owner = $this->owner();
        Category::where('slug', 'tecnologia')->update(['slug' => 'technology']);
        $this->artisan('campaigns:prepare-guide-demo', ['ownerEmail' => $owner->email])->assertSuccessful();
        $main = Campaign::where('slug', 'guide-demo-laboratorio-'.$owner->id)->firstOrFail();
        $this->assertSame(2, Campaign::count());
        $this->assertSame(2, (int) $owner->entrepreneur()->value('total_campaigns'));
        $this->assertSame(0.0, $main->current_amount);
        $this->assertSame(10000.0, (float) $main->fundingPlan()->sum('amount'));
        $this->getJson('/api/v1/campaigns/public?hasVideo=1&categoryId='.$main->category_id)->assertOk()
            ->assertJsonCount(2, 'data.data');
        $this->getJson('/api/v1/campaigns/public/updates/recent')->assertOk()->assertSee('DEMO - Avance para el manual');
        $documents = $this->getJson('/api/v1/campaigns/public/'.$main->id.'/documents')
            ->assertOk()->assertJsonCount(1, 'data')->json('data');
        $this->get($documents[0]['fileUrl'])->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $milestones = $this->getJson('/api/v1/campaigns/'.$main->id.'/milestones')->assertOk()->json('data');
        $this->assertCount(2, $milestones);
        $this->get($milestones[0]['evidenceUrls'][0]['url'])->assertOk();
    }

    public function test_repeating_preparation_preserves_edits_and_refreshes_only_the_requested_story(): void
    {
        $owner = $this->owner();
        $arguments = ['ownerEmail' => $owner->email];
        $this->artisan('campaigns:prepare-guide-demo', $arguments)->assertSuccessful();
        $campaign = Campaign::first();
        $campaign->update(['title' => 'Título editado por el propietario']);
        $update = CampaignUpdate::first();
        $update->update(['title' => 'Novedad editada por el propietario']);
        $milestone = $update->milestone;
        $milestone->update(['title' => 'Hito editado por el propietario']);
        $this->travel(2)->days();
        $this->getJson('/api/v1/campaigns/public/updates/recent')->assertJsonCount(0, 'data');
        $this->artisan('campaigns:prepare-guide-demo', $arguments)->assertSuccessful();
        $this->assertSame($update->created_at->toDateTimeString(), $update->fresh()->created_at->toDateTimeString());
        $this->artisan('campaigns:prepare-guide-demo', [...$arguments, '--refresh-story' => true])->assertSuccessful();
        $this->assertSame('Título editado por el propietario', $campaign->fresh()->title);
        $this->assertSame('Novedad editada por el propietario', $update->fresh()->title);
        $this->assertSame('Hito editado por el propietario', $milestone->fresh()->title);
        $this->assertSame(2, Campaign::count());
        $this->assertDatabaseCount('campaign_documents', 1);
        $this->assertDatabaseCount('campaign_milestones', 2);
        $this->assertDatabaseCount('campaign_funding_plans', 4);
        $this->assertDatabaseCount('campaign_updates', 1);
        $this->getJson('/api/v1/campaigns/public/updates/recent')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_ineligible_owner_creates_no_demo_records(): void
    {
        $owner = $this->owner();
        $owner->update(['email_verified' => false]);
        $this->artisan('campaigns:prepare-guide-demo', ['ownerEmail' => $owner->email])->assertFailed();
        $this->assertDatabaseCount('campaigns', 0);
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_partial_failure_rolls_back_records_and_removes_the_new_pdf(): void
    {
        $owner = $this->owner();
        DB::listen(function ($query) {
            if (str_contains(strtolower($query->sql), 'insert into "campaign_updates"')) {
                throw new \RuntimeException('Simulated failure after creating the PDF.');
            }
        });
        $this->artisan('campaigns:prepare-guide-demo', ['ownerEmail' => $owner->email])->assertFailed();
        $this->assertDatabaseCount('campaigns', 0);
        $this->assertDatabaseCount('campaign_documents', 0);
        $this->assertSame([], Storage::disk('local')->allFiles());
    }
}

