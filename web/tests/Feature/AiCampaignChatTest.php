<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class AiCampaignChatTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
        config(['ai.free_tier_confirmed' => true, 'services.cloudflare_ai.account_id' => '0123456789abcdef0123456789abcdef']);
    }

    private function account(string $role = 'entrepreneur'): User
    {
        $user = User::factory()->create(['email' => Str::uuid().'@example.test']);
        $user->assignRole($role);

        return $user;
    }

    private function asUser(User $user): static
    {
        Auth::forgetGuards();

        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    private function payload(array $overrides = []): array
    {
        return [
            'messages' => [['role' => 'user', 'content' => 'Ayúdame a presentar esta idea.']],
            'campaignContext' => [
                'title' => 'Huerto comunitario',
                'shortDescription' => 'Alimentos frescos para el barrio',
                'description' => 'Instalaremos un huerto comunitario para abastecer a las familias cercanas.',
                'goalAmount' => 25000,
                'campaignType' => 'donation',
                'categoryNames' => ['Agricultura'],
            ],
            ...$overrides,
        ];
    }

    public function test_campaign_assistant_requires_an_authenticated_entrepreneur(): void
    {
        $this->postJson('/api/v1/ai-campaign/chat', $this->payload())->assertUnauthorized();
        $this->asUser($this->account('investor'))
            ->postJson('/api/v1/ai-campaign/chat', $this->payload())
            ->assertForbidden();
    }

    public function test_campaign_assistant_reports_missing_provider_configuration_as_unavailable(): void
    {
        config(['services.cloudflare_ai.token' => null]);
        Http::fake();

        $this->asUser($this->account())
            ->postJson('/api/v1/ai-campaign/chat', $this->payload())
            ->assertStatus(503)
            ->assertJsonPath('code', 'ai_not_configured')
            ->assertJsonMissingPath('reply');

        Http::assertNothingSent();
    }

    public function test_campaign_assistant_sends_the_draft_context_and_returns_a_controlled_suggestion(): void
    {
        config(['services.cloudflare_ai.token' => 'synthetic-ai-token']);
        Http::fake([
            'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions' => Http::response([
                'choices' => [['message' => ['content' => 'Explica cómo beneficiará el huerto a las familias.']]],
            ]),
        ]);

        $payload = $this->payload();
        $payload['campaignContext']['goalAmount'] = 9999999999999.99;
        $payload['campaignContext']['title'] = str_repeat('T', 200);
        $payload['campaignContext']['shortDescription'] = str_repeat('S', 1000);
        $payload['campaignContext']['description'] = str_repeat('D', 100000);
        $this->asUser($this->account())
            ->postJson('/api/v1/ai-campaign/chat', $payload)
            ->assertOk()
            ->assertJsonPath('reply', 'Explica cómo beneficiará el huerto a las familias.');

        Http::assertSent(function ($request): bool {
            $messages = $request['messages'];

            return $request->url() === 'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions'
                && $request['model'] === '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
                && ! array_key_exists('thinking', $request->data())
                && str_contains($messages[0]['content'], str_repeat('T', 200))
                && str_contains($messages[0]['content'], '9999999999999.99')
                && str_contains($messages[0]['content'], 'Agricultura')
                && $messages[1] === ['role' => 'user', 'content' => 'Ayúdame a presentar esta idea.'];
        });
    }

    public function test_campaign_assistant_returns_a_safe_retryable_error_when_the_provider_fails(): void
    {
        config(['services.cloudflare_ai.token' => 'synthetic-ai-token']);
        Http::fake(['https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions' => Http::response(['error' => 'secret provider detail'], 500)]);

        $this->asUser($this->account())
            ->postJson('/api/v1/ai-campaign/chat', $this->payload())
            ->assertStatus(502)
            ->assertJsonPath('code', 'ai_unavailable')
            ->assertJsonPath('message', 'No se pudo obtener una sugerencia ahora. Intenta nuevamente.')
            ->assertJsonMissing(['secret provider detail']);
    }

    public function test_campaign_assistant_does_not_present_an_empty_provider_response_as_a_suggestion(): void
    {
        config(['services.cloudflare_ai.token' => 'synthetic-ai-token']);
        Http::fake([
            'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions' => Http::response([
                'choices' => [['message' => ['content' => '   ']]],
            ]),
        ]);

        $this->asUser($this->account())
            ->postJson('/api/v1/ai-campaign/chat', $this->payload())
            ->assertStatus(502)
            ->assertJsonPath('code', 'ai_unavailable')
            ->assertJsonMissingPath('reply');
    }

    public function test_invalid_campaign_goals_are_rejected_before_contacting_the_provider(): void
    {
        Http::fake();
        $this->asUser($this->account());
        foreach ([0, 1.001, 10000000000000] as $goal) {
            $payload = $this->payload();
            $payload['campaignContext']['goalAmount'] = $goal;
            $this->postJson('/api/v1/ai-campaign/chat', $payload)
                ->assertUnprocessable()->assertJsonValidationErrors('campaignContext.goalAmount');
        }
        Http::assertNothingSent();
    }

    public function test_campaign_context_rejects_fields_outside_the_supported_draft(): void
    {
        $payload = $this->payload();
        $payload['campaignContext']['unrelatedInternalData'] = 'ignored fields are not accepted';

        $this->asUser($this->account())
            ->postJson('/api/v1/ai-campaign/chat', $payload)
            ->assertUnprocessable()
            ->assertJsonValidationErrors('campaignContext');
    }

    public function test_support_reports_missing_configuration_as_an_error_without_a_synthetic_reply(): void
    {
        Http::preventStrayRequests();
        foreach ([null, '', '   ', 'tu_api_key_aqui'] as $key) {
            config(['services.cloudflare_ai.token' => $key]);
            $this->postJson('/api/v1/ai-support/chat', ['messages' => [['role' => 'user', 'content' => '¿Dónde veo mis aportes?']]])
                ->assertStatus(503)->assertJsonPath('code', 'ai_not_configured')->assertJsonMissingPath('reply');
        }
    }

    public function test_support_uses_the_configured_model_and_returns_only_the_provider_reply(): void
    {
        config(['services.cloudflare_ai.token' => 'test-key', 'services.cloudflare_ai.support_model' => '@cf/meta/llama-3.3-70b-instruct-fp8-fast']);
        Http::fake(['https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1/chat/completions' => Http::response([
            'choices' => [['finish_reason' => 'stop', 'message' => ['content' => 'Abre Mi panel y selecciona Mis aportes.']]],
        ])]);
        $this->postJson('/api/v1/ai-support/chat', ['messages' => [['role' => 'user', 'content' => '¿Dónde veo mis aportes?']]])
            ->assertOk()->assertJsonPath('reply', 'Abre Mi panel y selecciona Mis aportes.');
        Http::assertSent(fn ($request) => $request['model'] === '@cf/meta/llama-3.3-70b-instruct-fp8-fast' && ! array_key_exists('thinking', $request->data()));
    }

    public function test_both_assistants_preserve_provider_rate_limits_and_allow_a_later_retry(): void
    {
        config(['services.cloudflare_ai.token' => 'test-key']);
        $this->asUser($this->account());
        Http::fakeSequence()
            ->push(['error' => 'private provider details'], 429, ['Retry-After' => '120'])
            ->push(['choices' => [['message' => ['content' => 'Respuesta tras el reintento.']]]])
            ->push(['error' => 'private provider details'], 429, ['Retry-After' => '120'])
            ->push(['choices' => [['message' => ['content' => 'Respuesta tras el reintento.']]]]);
        foreach (['ai-support', 'ai-campaign'] as $assistant) {
            $this->postJson('/api/v1/'.$assistant.'/chat', $this->payload())->assertStatus(429)
                ->assertHeader('Retry-After', '120')->assertJsonPath('code', 'ai_rate_limited')->assertJsonMissingPath('reply');
            $this->postJson('/api/v1/'.$assistant.'/chat', $this->payload())->assertOk()
                ->assertJsonPath('reply', 'Respuesta tras el reintento.');
        }
    }

    public function test_both_assistants_reject_provider_errors_empty_and_incomplete_replies(): void
    {
        config(['services.cloudflare_ai.token' => 'test-key']);
        $this->asUser($this->account());
        foreach (['ai-support', 'ai-campaign'] as $assistant) {
            foreach ([401, 402, 500] as $status) {
                Http::fake(['*' => Http::response(['error' => 'private provider details'], $status)]);
                $this->postJson('/api/v1/'.$assistant.'/chat', $this->payload())->assertStatus(502)
                    ->assertJsonPath('code', 'ai_unavailable')->assertJsonMissingPath('reply')->assertDontSee('private provider details');
            }
            foreach ([
                ['choices' => [['message' => ['content' => '   ']]]],
                ['choices' => [['finish_reason' => 'length', 'message' => ['content' => 'Respuesta cortada']]]],
                ['choices' => [['message' => ['content' => ['unexpected' => 'object']]]]],
            ] as $body) {
                Http::fake(['*' => Http::response($body)]);
                $this->postJson('/api/v1/'.$assistant.'/chat', $this->payload())->assertStatus(502)
                    ->assertJsonPath('code', 'ai_unavailable')->assertJsonMissingPath('reply');
            }
            Http::fake(['*' => Http::failedConnection()]);
            $this->postJson('/api/v1/'.$assistant.'/chat', $this->payload())->assertStatus(502)
                ->assertJsonPath('code', 'ai_unavailable')->assertJsonMissingPath('reply');
        }
    }
}
