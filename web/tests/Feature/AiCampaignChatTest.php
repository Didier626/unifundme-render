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
        config(['services.deepseek.key' => null]);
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
        config(['services.deepseek.key' => 'test-deepseek-key']);
        Http::fake([
            'https://api.deepseek.com/chat/completions' => Http::response([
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

            return $request->url() === 'https://api.deepseek.com/chat/completions'
                && $request['model'] === 'deepseek-chat'
                && str_contains($messages[0]['content'], str_repeat('T', 200))
                && str_contains($messages[0]['content'], '9999999999999.99')
                && str_contains($messages[0]['content'], 'Agricultura')
                && $messages[1] === ['role' => 'user', 'content' => 'Ayúdame a presentar esta idea.'];
        });
    }

    public function test_campaign_assistant_returns_a_safe_retryable_error_when_the_provider_fails(): void
    {
        config(['services.deepseek.key' => 'test-deepseek-key']);
        Http::fake(['https://api.deepseek.com/chat/completions' => Http::response(['error' => 'secret provider detail'], 500)]);

        $this->asUser($this->account())
            ->postJson('/api/v1/ai-campaign/chat', $this->payload())
            ->assertStatus(502)
            ->assertJsonPath('code', 'ai_unavailable')
            ->assertJsonPath('message', 'No se pudo obtener una sugerencia ahora. Intenta nuevamente.')
            ->assertJsonMissing(['secret provider detail']);
    }

    public function test_campaign_assistant_does_not_present_an_empty_provider_response_as_a_suggestion(): void
    {
        config(['services.deepseek.key' => 'test-deepseek-key']);
        Http::fake([
            'https://api.deepseek.com/chat/completions' => Http::response([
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
}
