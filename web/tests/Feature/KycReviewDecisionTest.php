<?php

namespace Tests\Feature;

use App\Models\EntrepreneurProfile;
use App\Models\Notification;
use App\Models\User;
use App\Services\Notifier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Tests\TestCase;

class KycReviewDecisionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
    }

    private function user(string $role = 'admin'): User
    {
        $user = User::create(['email' => Str::uuid().'@example.test', 'email_verified' => true]);
        $user->assignRole($role);

        return $user;
    }

    private function pending(): EntrepreneurProfile
    {
        return EntrepreneurProfile::create(['user_id' => $this->user('entrepreneur')->id,
            'first_name' => 'Persona', 'last_name' => 'Prueba', 'kyc_status' => 'pending', 'identity_verified' => false]);
    }

    private function login(User $user): static
    {
        Auth::forgetGuards();

        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    public function test_each_decision_is_saved_once_and_another_administrator_cannot_overwrite_it(): void
    {
        $first = $this->user();
        $second = $this->user();
        foreach (['approve', 'reject'] as $action) {
            $profile = $this->pending();
            $url = '/api/v1/admin/kyc/'.$profile->id.'/review';
            $this->login($first)->postJson($url, ['action' => $action, 'reason' => 'Documento ilegible.'])->assertOk();
            $saved = $profile->fresh()->getAttributes();
            $this->login($second)->postJson($url, ['action' => $action === 'approve' ? 'reject' : 'approve', 'reason' => 'Otra decisión.'])
                ->assertUnprocessable()->assertJsonPath('code', 'KYC_ALREADY_REVIEWED');
            $this->assertSame($saved, $profile->fresh()->getAttributes());
            $this->assertSame($action === 'approve' ? 'approved' : 'rejected', $profile->fresh()->kyc_status);
            $this->assertSame($action === 'approve', $profile->fresh()->identity_verified);
            $this->assertSame($action === 'approve' ? null : 'Documento ilegible.', $profile->fresh()->kyc_rejection_reason);
            $this->assertSame(1, Notification::where('user_id', $profile->user_id)->where('type_code', 'kyc_reviewed')->count());
        }
        $profile = $this->pending();
        $this->login($first)->postJson('/api/v1/admin/kyc/'.$profile->id.'/review', ['action' => 'reject'])->assertOk();
        $this->assertNull($profile->fresh()->kyc_rejection_reason);
    }

    public function test_notification_failure_rolls_back_the_decision_and_a_retry_succeeds(): void
    {
        $profile = $this->pending();
        $before = $profile->fresh()->getAttributes();
        $url = '/api/v1/admin/kyc/'.$profile->id.'/review';
        $notifier = \Mockery::mock(Notifier::class);
        $notifier->shouldReceive('send')->once()->andThrow(new \RuntimeException('Synthetic notification write failure'));
        $this->app->instance(Notifier::class, $notifier);
        $this->login($this->user())->postJson($url, ['action' => 'reject', 'reason' => 'Vuelve a subir el documento.'])->assertStatus(500);
        $this->assertSame($before, $profile->fresh()->getAttributes());
        $this->assertSame(0, Notification::where('user_id', $profile->user_id)->count());

        $this->app->forgetInstance(Notifier::class);
        $this->postJson($url, ['action' => 'reject', 'reason' => 'Vuelve a subir el documento.'])->assertOk();
        $this->assertSame('Vuelve a subir el documento.', $profile->fresh()->kyc_rejection_reason);
        $this->assertSame(1, Notification::where('user_id', $profile->user_id)->where('type_code', 'kyc_reviewed')->count());
    }

    public function test_a_stale_route_model_does_not_replace_a_decision_already_saved(): void
    {
        $profile = $this->pending();
        $stale = $profile->fresh();
        $url = '/api/v1/admin/kyc/'.$profile->id.'/review';
        $this->login($this->user())->postJson($url, ['action' => 'approve'])->assertOk();
        Route::bind('profile', fn () => $stale);
        $this->postJson($url, ['action' => 'reject', 'reason' => 'Solicitud anterior.'])
            ->assertUnprocessable()->assertJsonPath('code', 'KYC_ALREADY_REVIEWED');
        $this->assertSame('approved', $profile->fresh()->kyc_status);
        $this->assertTrue($profile->fresh()->identity_verified);
        $this->assertSame(1, Notification::where('user_id', $profile->user_id)->where('type_code', 'kyc_reviewed')->count());
    }

    public function test_validation_and_permission_errors_leave_the_request_pending(): void
    {
        $profile = $this->pending();
        $before = $profile->fresh()->getAttributes();
        $url = '/api/v1/admin/kyc/'.$profile->id.'/review';
        $this->login($this->user('entrepreneur'))->postJson($url, ['action' => 'approve'])->assertForbidden();
        $this->login($this->user())->postJson($url, ['action' => 'reject', 'reason' => str_repeat('x', 2001)])
            ->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->postJson($url, ['action' => 'invalid'])->assertUnprocessable();
        $this->assertSame($before, $profile->fresh()->getAttributes());
        $this->assertSame(0, Notification::where('user_id', $profile->user_id)->count());
    }
}
