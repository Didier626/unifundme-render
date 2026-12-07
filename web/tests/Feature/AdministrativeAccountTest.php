<?php

namespace Tests\Feature;

use App\Models\AdminProfile;
use App\Models\Campaign;
use App\Models\CampaignTeamInvitation;
use App\Models\Category;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class AdministrativeAccountTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
    }

    private function admin(string $role): User
    {
        $user = User::factory()->create();
        $user->assignRole($role);
        AdminProfile::create(['user_id' => $user->id, 'first_name' => 'Nombre', 'last_name' => 'Actual', 'access_level' => $role]);
        return $user;
    }

    private function login(User $user): static
    {
        Auth::forgetGuards();
        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    public function test_admin_and_superadmin_read_and_edit_only_their_own_administrative_details(): void
    {
        foreach (['admin', 'super_admin'] as $role) {
            $user = $this->admin($role);
            $other = $this->admin($role);
            $this->login($user)->getJson('/api/v1/admin/me/profile')->assertOk()
                ->assertJsonPath('data.firstName', 'Nombre')->assertJsonPath('data.email', $user->email)->assertJsonPath('data.accessLevel', $role);
            $this->putJson('/api/v1/admin/me/profile', ['firstName' => 'Editado', 'lastName' => 'Propietario', 'displayName' => 'Cuenta de prueba', 'bio' => 'Administración del sistema'])
                ->assertOk()->assertJsonPath('data.firstName', 'Editado');
            $this->assertSame('Nombre', $other->admin->first_name);
            $this->assertSame($role, $user->admin()->first()->access_level);
            $this->assertDatabaseMissing('investor_profiles', ['user_id' => $user->id]);
            $this->assertDatabaseMissing('entrepreneur_profiles', ['user_id' => $user->id]);
            $this->assertSame([$role], $user->roles()->pluck('name')->all());
            $this->putJson('/api/v1/admin/me/profile', ['firstName' => 'Editado', 'lastName' => 'Propietario', 'accessLevel' => 'super_admin'])->assertUnprocessable();
            $this->putJson('/api/v1/admin/me/profile', ['firstName' => 'Editado', 'lastName' => 'Propietario', 'access_level' => 'invalid', 'user_id' => $other->id])->assertOk();
            $this->assertSame($role, $user->admin()->first()->access_level);
        }
    }

    public function test_admin_profiles_are_private_and_validation_does_not_erase_saved_names(): void
    {
        $this->getJson('/api/v1/admin/me/profile')->assertUnauthorized();
        $donor = User::factory()->create(); $donor->assignRole('investor');
        $this->login($donor)->getJson('/api/v1/admin/me/profile')->assertForbidden();
        $admin = $this->admin('admin');
        $this->login($admin)->putJson('/api/v1/admin/me/profile', ['firstName' => '', 'lastName' => 'A'])->assertUnprocessable();
        $this->assertSame('Nombre', $admin->admin->first_name);
        $admin->admin()->update(['is_active' => false]);
        $this->getJson('/api/v1/admin/me/profile')->assertNotFound();
    }

    public function test_administrators_cannot_use_participant_profiles_capital_or_campaign_membership_even_with_legacy_roles(): void
    {
        foreach (['admin', 'super_admin'] as $role) {
            $user = $this->admin($role); $user->assignRole('investor'); $user->assignRole('entrepreneur');
            $this->login($user);
            foreach (['investors/me/profile', 'investors/me/capital', 'entrepreneurs/me/profile', 'users/me/campaign-invitations', 'users/me/shared-campaigns', 'users/me/saved-campaigns'] as $path) {
                $this->getJson('/api/v1/'.$path)->assertForbidden();
            }
            $this->postJson('/api/v1/investors/me/profile', ['firstName' => 'Nombre', 'lastName' => 'Prueba'])->assertForbidden();
            $this->postJson('/api/v1/investors/me/capital/add', ['amount' => 100])->assertForbidden();
            $this->assertDatabaseMissing('investor_profiles', ['user_id' => $user->id]);
        }
    }

    public function test_administrators_cannot_be_invited_or_accept_an_old_invitation(): void
    {
        $owner = User::factory()->create(); $owner->assignRole('entrepreneur');
        $campaign = Campaign::create(['creator_id' => $owner->id, 'category_id' => Category::first()->id,
            'title' => 'Campaña de prueba', 'description' => 'Descripción', 'slug' => (string) Str::uuid(), 'status' => 'draft', 'campaign_type' => 'donation', 'goal_amount' => 1000]);
        foreach (['admin', 'super_admin'] as $role) {
            $recipient = $this->admin($role);
            $this->login($owner)->postJson('/api/v1/campaigns/'.$campaign->id.'/team/invitations', ['email' => $recipient->email, 'requestId' => (string) Str::uuid()])
                ->assertUnprocessable()->assertJsonValidationErrors('email');
            $this->assertDatabaseMissing('campaign_team_invitations', ['recipient_id' => $recipient->id]);
            $old = CampaignTeamInvitation::create(['campaign_id' => $campaign->id, 'recipient_id' => $recipient->id, 'invited_by' => $owner->id,
                'request_id' => (string) Str::uuid(), 'status' => 'pending', 'expires_at' => now()->addDay()]);
            $this->assertFalse($old->canNotify($recipient), 'A queued invitation must not be emailed to an administrative account.');
            $this->assertFalse($old->apiData()['canResend']);
            $this->login($recipient)->postJson('/api/v1/users/me/campaign-invitations/'.$old->id.'/response', ['decision' => 'accepted'])->assertForbidden();
            $this->assertSame('pending', $old->fresh()->status);
            $this->assertDatabaseMissing('campaign_team_members', ['user_id' => $recipient->id]);
        }
    }
}
