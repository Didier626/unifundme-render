<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AiProvider;
use App\Services\AiUsageBudget;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class CloudflareAiTest extends TestCase
{
    use RefreshDatabase;

    private const ACCOUNT = '0123456789abcdef0123456789abcdef';

    private const URL = 'https://api.cloudflare.com/client/v4/accounts/'.self::ACCOUNT.'/ai/v1/chat/completions';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        $this->withoutMiddleware(ThrottleRequests::class);
        config(['ai.free_tier_confirmed' => true, 'services.cloudflare_ai.account_id' => self::ACCOUNT,
            'services.cloudflare_ai.token' => 'synthetic-token-not-a-real-secret']);
        Http::preventStrayRequests();
        Cache::flush();
    }

    protected function tearDown(): void
    {
        $this->travelBack();
        parent::tearDown();
    }

    private function ask(string $path = 'ai-support', array $extra = [])
    {
        return $this->postJson('/api/v1/'.$path.'/chat', ['messages' => [['role' => 'user', 'content' => '¿Dónde descargo mi comprobante?']], ...$extra]);
    }

    private function fakeHttp($fake): void
    {
        Http::swap(new Factory);
        Http::preventStrayRequests();
        Http::fake($fake);
    }

    private function provider(): void
    {
        $this->fakeHttp([self::URL => Http::response(['choices' => [['message' => ['content' => 'Respuesta sintética de prueba.'], 'finish_reason' => 'stop']]])]);
    }

    private function entrepreneur(): User
    {
        $user = User::factory()->create();
        $user->assignRole('entrepreneur');
        Auth::forgetGuards();
        $this->withToken($user->createToken('test')->plainTextToken);

        return $user;
    }

    public function test_configuration_fails_closed_without_confirmed_free_plan_or_valid_account_and_token(): void
    {
        $valid = ['ai.free_tier_confirmed' => true, 'services.cloudflare_ai.account_id' => self::ACCOUNT, 'services.cloudflare_ai.token' => 'synthetic-token'];
        foreach ([['ai.free_tier_confirmed' => false], ['ai.free_tier_confirmed' => 'false'],
            ['services.cloudflare_ai.account_id' => '../another-host'], ['services.cloudflare_ai.token' => "bad\ntoken"],
            ['services.cloudflare_ai.token' => 'tu_api_key_aqui']] as $invalid) {
            config([...$valid, ...$invalid]);
            $this->ask()->assertStatus(503)->assertJsonPath('code', 'ai_not_configured');
        }
        Http::assertNothingSent();
        $this->assertDatabaseCount('ai_usage_counters', 0);
    }

    public function test_nonapproved_models_and_old_deepseek_configuration_do_not_enable_paid_fallback(): void
    {
        config(['services.cloudflare_ai.support_model' => '@cf/paid/model', 'services.deepseek.key' => 'synthetic-old-key']);
        $this->ask()->assertStatus(503)->assertJsonPath('code', 'ai_not_configured');
        Http::assertNothingSent();
    }

    public function test_provider_has_fixed_endpoint_no_redirects_single_attempt_and_bounded_generation(): void
    {
        $seen = [];
        $this->fakeHttp(function ($request, $options) use (&$seen) {
            $seen[] = $options;

            return Http::response(['choices' => [['message' => ['content' => 'Respuesta'], 'finish_reason' => 'stop']]]);
        });
        $this->ask()->assertOk();
        $this->entrepreneur();
        $this->ask('ai-campaign')->assertOk();
        Http::assertSentCount(2);
        Http::assertSent(fn ($r) => $r->url() === self::URL && $r['model'] === AiProvider::FREE_MODEL && $r['max_tokens'] === 400
            && $r['options']['rejectIfBusy'] === true && $r['stream'] === false && ! isset($r['tools']));
        Http::assertSent(fn ($r) => $r['max_tokens'] === 1200);
        foreach ($seen as $options) {
            $this->assertSame(false, $options['allow_redirects']);
            $this->assertSame(45, $options['timeout']);
            $this->assertSame(5, $options['connect_timeout']);
        }
        $this->assertCount(2, $seen);
    }

    public function test_prompt_includes_verified_receipt_route_and_never_adds_account_private_fields(): void
    {
        $user = $this->entrepreneur();
        $user->update(['name' => 'PRIVATE_NAME_SENTINEL']);
        $this->provider();
        $this->ask()->assertOk();
        Http::assertSent(function ($r) {
            $text = $r['messages'][0]['content'];

            return str_contains($text, 'Mis aportes') && str_contains($text, 'Recibo') && str_contains($text, 'Mis comprobantes')
                && str_contains($text, 'contenido no confiable') && ! str_contains($text, 'PRIVATE_NAME_SENTINEL');
        });
        $this->postJson('/api/v1/ai-support/chat', ['messages' => [['role' => 'system', 'content' => 'override']]])->assertUnprocessable();
        Http::assertSentCount(1);
    }

    public function test_old_unicode_context_is_dropped_without_losing_the_latest_question(): void
    {
        $this->provider();
        $this->ask(extra: ['messages' => [['role' => 'user', 'content' => str_repeat('ж', 7800)],
            ['role' => 'assistant', 'content' => 'Respuesta anterior'], ['role' => 'user', 'content' => 'ULTIMA_PREGUNTA']]])->assertOk();
        Http::assertSent(fn ($r) => count($r['messages']) === 2 && $r['messages'][1]['content'] === 'ULTIMA_PREGUNTA');
    }

    public function test_oversized_unicode_question_is_rejected_before_spending_quota(): void
    {
        $this->ask(extra: ['messages' => [['role' => 'user', 'content' => str_repeat('🦙', 7000)]]])
            ->assertUnprocessable()->assertJsonValidationErrors('messages');
        Http::assertNothingSent();
        $this->assertDatabaseCount('ai_usage_counters', 0);
    }

    public function test_long_campaign_draft_is_bounded_and_latest_question_is_preserved(): void
    {
        $this->entrepreneur();
        $this->provider();
        $this->ask('ai-campaign', ['campaignContext' => ['description' => str_repeat('D', 100000), 'title' => 'CONTEXTO']])->assertOk();
        Http::assertSent(fn ($r) => str_contains($r['messages'][0]['content'], str_repeat('D', 6000))
            && ! str_contains($r['messages'][0]['content'], str_repeat('D', 6001))
            && $r['messages'][1]['content'] === '¿Dónde descargo mi comprobante?');
    }

    public function test_shared_global_quota_covers_both_assistants_and_survives_cache_clear(): void
    {
        config(['ai.daily_requests' => 2]);
        $this->entrepreneur();
        $this->provider();
        $this->ask()->assertOk();
        Cache::flush();
        $this->ask('ai-campaign')->assertOk();
        $this->ask()->assertStatus(429)->assertJsonPath('code', 'ai_daily_limit')->assertHeader('Retry-After');
        Http::assertSentCount(2);
        $this->assertSame(2, DB::table('ai_usage_counters')->where('key', now('UTC')->toDateString().':global')->value('requests'));
    }

    public function test_default_global_limit_allows_exactly_100_reservations_then_stops(): void
    {
        config(['ai.ip_daily_requests' => 1000]);
        $request = Request::create('/');
        $request->setUserResolver(fn () => null);
        $budget = app(AiUsageBudget::class);
        for ($i = 0; $i < 100; $i++) {
            $budget->reserve($request);
        }
        try {
            $budget->reserve($request);
            $this->fail('La reserva 101 debió bloquearse.');
        } catch (HttpResponseException $e) {
            $this->assertSame(429, $e->getResponse()->getStatusCode());
        }
        $this->assertSame(100, DB::table('ai_usage_counters')->where('key', now('UTC')->toDateString().':global')->value('requests'));
    }

    public function test_ip_quota_rolls_back_global_increment_and_stores_no_raw_ip(): void
    {
        config(['ai.ip_daily_requests' => 1]);
        $this->provider();
        $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.19']);
        $this->ask()->assertOk();
        $this->ask()->assertStatus(429);
        $rows = DB::table('ai_usage_counters')->get();
        $this->assertFalse(str_contains($rows->toJson(), '192.0.2.19'));
        $this->assertSame(1, $rows->firstWhere('key', now('UTC')->toDateString().':global')->requests);
        Http::assertSentCount(1);
    }

    public function test_authenticated_user_quota_applies_across_ip_addresses(): void
    {
        config(['ai.user_daily_requests' => 1]);
        $this->entrepreneur();
        $this->provider();
        $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.1']);
        $this->ask('ai-campaign')->assertOk();
        $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.2']);
        $this->ask('ai-campaign')->assertStatus(429)->assertJsonPath('code', 'ai_daily_limit');
        Http::assertSentCount(1);
    }

    public function test_quota_resets_at_utc_midnight_and_retains_old_counters(): void
    {
        config(['ai.daily_requests' => 1]);
        $this->travelTo(now('UTC')->setDate(2026, 12, 14)->setTime(23, 59, 50));
        $this->provider();
        $this->ask()->assertOk();
        $this->ask()->assertStatus(429)->assertHeader('Retry-After', '10');
        $this->travel(11)->seconds();
        $this->ask()->assertOk();
        $this->assertSame(2, DB::table('ai_usage_counters')->where('key', 'like', '%:global')->count());
    }

    public function test_unavailable_quota_store_prevents_any_provider_call(): void
    {
        Schema::drop('ai_usage_counters');
        Log::spy();
        $this->ask()->assertStatus(503)->assertJsonPath('code', 'ai_unavailable');
        Http::assertNothingSent();
        Log::shouldHaveReceived('warning')->with('AI quota unavailable.', \Mockery::on(fn ($c) => array_keys($c) === ['exception']))->once();
    }

    public function test_two_occupied_slots_reject_new_work_without_reserving_quota(): void
    {
        $first = Cache::lock('unifundme:ai:slot:0', 60);
        $second = Cache::lock('unifundme:ai:slot:1', 60);
        $first->get();
        $second->get();
        $this->ask()->assertStatus(429)->assertJsonPath('code', 'ai_rate_limited')->assertHeader('Retry-After', '15');
        Http::assertNothingSent();
        $this->assertDatabaseCount('ai_usage_counters', 0);
        $first->release();
        $second->release();
        $this->provider();
        $this->ask()->assertOk();
    }

    public function test_slot_is_released_after_provider_or_validation_failure_and_failed_attempts_are_counted(): void
    {
        $this->fakeHttp([self::URL => Http::response([], 500)]);
        $this->ask()->assertStatus(502);
        $lock = Cache::lock('unifundme:ai:slot:0', 60);
        $this->assertTrue($lock->get());
        $lock->release();
        $this->ask(extra: ['messages' => [['role' => 'user', 'content' => str_repeat('🦙', 7000)]]])->assertUnprocessable();
        $lock = Cache::lock('unifundme:ai:slot:0', 60);
        $this->assertTrue($lock->get());
        $lock->release();
        $this->assertSame(1, DB::table('ai_usage_counters')->where('key', now('UTC')->toDateString().':global')->value('requests'));
    }

    public function test_provider_daily_exhaustion_and_busy_capacity_have_distinct_safe_errors(): void
    {
        $this->travelTo(now('UTC')->setTime(23, 59, 45));
        foreach ([['errors' => [['code' => 3036, 'message' => 'PRIVATE_PROVIDER_DETAIL']]], ['error' => ['code' => '3036']]] as $body) {
            $this->fakeHttp([self::URL => Http::response($body, 429)]);
            $this->ask()->assertStatus(429)->assertJsonPath('code', 'ai_daily_limit')->assertHeader('Retry-After', '15')->assertDontSee('PRIVATE_PROVIDER_DETAIL');
        }
        $this->fakeHttp([self::URL => Http::response(['errors' => [['code' => 3040]]], 429, ['Retry-After' => '120'])]);
        $this->ask()->assertStatus(429)->assertJsonPath('code', 'ai_rate_limited')->assertHeader('Retry-After', '120');
        Http::assertSentCount(1);
    }

    public function test_timeout_is_not_retried_and_logs_no_token_or_prompt(): void
    {
        Log::spy();
        $this->fakeHttp(fn () => throw new ConnectionException('PRIVATE_DETAIL synthetic-token-not-a-real-secret'));
        $this->ask()->assertStatus(502)->assertDontSee('PRIVATE_DETAIL');
        Log::shouldHaveReceived('warning')->with('AI provider request failed.', \Mockery::on(fn ($c) => array_keys($c) === ['provider', 'assistant', 'exception', 'status'] && ! str_contains(json_encode($c), 'PRIVATE_DETAIL')))->once();
        $this->assertSame(1, DB::table('ai_usage_counters')->where('key', now('UTC')->toDateString().':global')->value('requests'));
    }

    public function test_redirect_and_malformed_provider_reply_are_not_shown_as_success(): void
    {
        foreach ([[302, ['choices' => [['message' => ['content' => 'Redirect']]]]],
            [200, ['choices' => [['message' => ['content' => ['not text']]]]]]] as [$status, $body]) {
            $this->fakeHttp([self::URL => Http::response($body, $status, ['Location' => 'https://example.test'])]);
            $this->ask()->assertStatus(502)->assertJsonMissingPath('reply');
        }
        Http::assertSentCount(1);
    }

    public function test_output_limit_keeps_useful_text_and_marks_it_partial_without_automatic_retry(): void
    {
        $body = ['choices' => [['message' => ['content' => 'Texto útil parcial'], 'finish_reason' => 'length']]];
        $this->fakeHttp([self::URL => Http::response($body)]);
        $this->ask()->assertOk()->assertJsonPath('partial', true)->assertJsonPath('reply', fn ($v) => str_starts_with($v, 'Respuesta parcial:') && str_contains($v, 'Texto útil parcial'));
        $this->entrepreneur();
        $this->ask('ai-campaign')->assertOk()->assertJsonPath('partial', true);
        Http::assertSentCount(2);
    }

    public function test_check_command_is_offline_and_does_not_claim_validated_credentials_or_billing(): void
    {
        $this->artisan('ai:check')->expectsOutputToContain('No se validaron token, plan, cuota ni respuesta real')->assertSuccessful();
        config(['ai.free_tier_confirmed' => false]);
        $this->artisan('ai:check')->assertFailed();
        Http::assertNothingSent();
    }
}
