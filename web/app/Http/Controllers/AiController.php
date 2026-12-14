<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Services\AiPrompt;
use App\Services\AiProvider;
use App\Services\AiUsageBudget;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

class AiController extends Controller
{
    public function chat(Request $r)
    {
        $campaign = str_contains($r->path(), 'ai-campaign');
        $rules = [
            'messages' => 'required|array|min:1|max:30',
            'messages.*.role' => 'required|in:user,assistant',
            'messages.*.content' => 'required|string|max:8000',
            'campaignContext' => 'nullable|array',
        ];
        if ($campaign) {
            $goal = $r->input('campaignContext.goalAmount');
            if (is_float($goal)) {
                $r->merge(['campaignContext.goalAmount' => json_encode($goal)]);
            }
            $rules['campaignContext'] = 'nullable|array:title,shortDescription,description,goalAmount,campaignType,categoryNames';
            $rules += [
                'campaignContext.title' => 'nullable|string|max:200',
                'campaignContext.shortDescription' => 'nullable|string|max:1000',
                'campaignContext.description' => 'nullable|string|max:100000',
                'campaignContext.goalAmount' => 'nullable|'.Campaign::GOAL_AMOUNT_RULES,
                'campaignContext.campaignType' => 'nullable|string|max:60',
                'campaignContext.categoryNames' => 'nullable|array|max:10',
                'campaignContext.categoryNames.*' => 'string|max:80',
            ];
        }
        $data = $r->validate($rules);
        $provider = app(AiProvider::class);
        $configuration = $provider->configuration($campaign);
        if ($configuration === null) {
            return response()->json(['code' => 'ai_not_configured', 'message' => 'El asistente no está habilitado en este entorno.'], 503);
        }
        $slot = null;
        try {
            for ($i = 0; $i < (int) config('ai.concurrent_requests', 2); $i++) {
                $candidate = Cache::lock('unifundme:ai:slot:'.$i, 60);
                if ($candidate->get()) {
                    $slot = $candidate;
                    break;
                }
            }
        } catch (\Throwable) {
            return response()->json(['code' => 'ai_unavailable', 'message' => 'El asistente no está disponible ahora. Intenta nuevamente.'], 503);
        }
        if ($slot === null) {
            return response()->json(['code' => 'ai_rate_limited', 'message' => 'El asistente está atendiendo otras consultas. Intenta de nuevo en unos segundos.'], 429)->header('Retry-After', '15');
        }
        try {
            // Build the prompt before reserving quota: a missing help file costs no call.
            $messages = app(AiPrompt::class)->messages($data, $campaign);
            app(AiUsageBudget::class)->reserve($r);
            $response = $provider->request($configuration, $messages, $campaign);
            if ($response->status() === 429) {
                $providerCode = $response->json('errors.0.code') ?? $response->json('error.code');
                $daily = (string) $providerCode === '3036';
                $raw = (string) $response->header('Retry-After');
                $seconds = $daily ? AiUsageBudget::midnightRetry() : (ctype_digit($raw) ? max(1, min(3600, (int) $raw)) : 60);

                return response()->json(['code' => $daily ? 'ai_daily_limit' : 'ai_rate_limited',
                    'message' => $daily ? 'Se agotó la cuota gratuita de IA por hoy. Vuelve a consultar cuando se renueve.'
                        : 'Alcanzaste el límite temporal de consultas. Espera antes de reintentar.'], 429)->header('Retry-After', (string) $seconds);
            }
            $response->throw();
            $reply = $response->json('choices.0.message.content');
            $finishReason = $response->json('choices.0.finish_reason');
            if (! $response->successful() || ! is_string($reply) || trim($reply) === '' || mb_strlen($reply) > 16000
                || ($finishReason !== null && ! in_array($finishReason, ['stop', 'length'], true))) {
                throw new \UnexpectedValueException('The AI provider returned an invalid response.');
            }

            $partial = $finishReason === 'length';
            if ($partial) {
                // Conservar texto útil y advertirlo explícitamente, incluso a clientes anteriores.
                Log::notice('AI response incomplete.', ['provider' => 'cloudflare', 'assistant' => $campaign ? 'campaign' : 'support', 'reason' => 'output_limit']);
                $reply = "Respuesta parcial: se alcanzó el límite de extensión. Revisa el texto y pide una respuesta más breve si lo necesitas.\n\n".$reply;
            }

            return response()->json(['reply' => $reply, 'partial' => $partial]);
        } catch (HttpResponseException|ValidationException $e) {
            throw $e;
        } catch (\Throwable $e) {
            Log::warning('AI provider request failed.', ['provider' => 'cloudflare', 'assistant' => $campaign ? 'campaign' : 'support',
                'exception' => get_class($e), 'status' => $e instanceof RequestException ? $e->response->status() : null]);

            return response()->json(['code' => 'ai_unavailable', 'message' => $campaign
                ? 'No se pudo obtener una sugerencia ahora. Intenta nuevamente.'
                : 'No se pudo obtener una respuesta ahora. Intenta nuevamente.'], 502);
        } finally {
            try {
                $slot->release();
            } catch (\Throwable) {
                // The 60-second lease expires; never expose cache credentials.
            }
        }
    }
}
