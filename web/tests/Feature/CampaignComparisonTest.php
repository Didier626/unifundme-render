<?php

namespace Tests\Feature;

use App\Models\Campaign;
use App\Models\Category;
use App\Models\EntrepreneurProfile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class CampaignComparisonTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_details_expose_only_the_identity_verification_indicator_for_comparison(): void
    {
        $this->seed();
        $user = User::factory()->create();
        $profile = EntrepreneurProfile::create(['user_id' => $user->id,
            'first_name' => 'Persona', 'last_name' => 'Prueba', 'identity_verified' => true,
            'verification_documents' => ['document' => 'PRIVATE-KYC-DOCUMENT']]);
        $campaign = Campaign::create(['creator_id' => $user->id, 'category_id' => Category::first()->id,
            'title' => 'Comparar proyecto', 'slug' => (string) Str::uuid(), 'status' => 'published', 'goal_amount' => 1000]);
        $path = '/api/v1/campaigns/public/'.$campaign->id;
        $this->getJson($path)->assertOk()->assertJsonPath('data.entrepreneurIdentityVerified', true)
            ->assertDontSee('PRIVATE-KYC-DOCUMENT');
        $profile->update(['identity_verified' => false]);
        $this->getJson($path)->assertJsonPath('data.entrepreneurIdentityVerified', false);
        $profile->delete();
        $this->getJson($path)->assertJsonPath('data.entrepreneurIdentityVerified', null);
        $campaign->update(['status' => 'draft']);
        $this->getJson($path)->assertNotFound();
        $campaign->update(['status' => 'completed', 'published_at' => now()->subDay()]);
        $this->getJson($path)->assertOk();
        $campaign->update(['status' => 'suspended']);
        $this->getJson($path)->assertNotFound();
    }
}
