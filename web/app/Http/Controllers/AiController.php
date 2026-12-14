<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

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
        $key = config('services.deepseek.key');
        $normalizedKey = is_string($key) ? trim($key) : '';
        $key = $normalizedKey;
        if ($normalizedKey === '' || $normalizedKey === 'tu_api_key_aqui') {
            return response()->json([
                'code' => 'ai_not_configured',
                'message' => 'El asistente no está habilitado en este entorno.',
            ], 503);
        }
        $system = $campaign ? 'Eres CampaignAI, asistente de crowdfunding de UniFundMe en Bolivia. Ayuda a redactar campañas, estructurar recompensas por porcentajes y analizar recaudación. Responde en español con ejemplos concretos, máximo 400 palabras.' : 'Eres el asistente de soporte de UniFundMe, plataforma de crowdfunding de Bolivia. Responde en español en 3 o 4 oraciones sobre campañas, KYC, aportes y DonaTok. No inventes datos; sugiere contactar soporte cuando no sepas.';
        if ($campaign && ! empty($data['campaignContext'])) {
            $system .= "\nDatos de campaña proporcionados por el usuario: ".json_encode($data['campaignContext'], JSON_UNESCAPED_UNICODE);
        }
        try {
            $response = Http::withToken($key)->connectTimeout(10)->timeout(90)->post('https://api.deepseek.com/chat/completions', [
                'model' => config('services.deepseek.'.($campaign ? 'campaign_model' : 'support_model')),
                'messages' => [['role' => 'system', 'content' => $system], ...$data['messages']],
                'thinking' => ['type' => 'disabled'],
                'max_tokens' => 1200,
            ]);
            if ($response->status() === 429) {
                $retryAfter = (string) $response->header('Retry-After');
                $seconds = ctype_digit($retryAfter) ? max(1, min(3600, (int) $retryAfter)) : 60;

                return response()->json([
                    'code' => 'ai_rate_limited',
                    'message' => 'Alcanzaste el límite temporal de consultas. Espera antes de reintentar.',
                ], 429)->header('Retry-After', (string) $seconds);
            }
            $response->throw();
            $reply = $response->json('choices.0.message.content');
            $finishReason = $response->json('choices.0.finish_reason');
            if (! is_string($reply) || trim($reply) === '' || ($finishReason !== null && $finishReason !== 'stop')) {
                throw new \UnexpectedValueException('The AI provider returned an empty response.');
            }

            return response()->json(['reply' => $reply]);
        } catch (\Throwable $e) {
            Log::warning('AI provider request failed.', [
                'assistant' => $campaign ? 'campaign' : 'support',
                'exception' => get_class($e),
                'status' => $e instanceof \Illuminate\Http\Client\RequestException ? $e->response->status() : null,
            ]);

            if ($campaign) {
                return response()->json([
                    'code' => 'ai_unavailable',
                    'message' => 'No se pudo obtener una sugerencia ahora. Intenta nuevamente.',
                ], 502);
            }

            return response()->json([
                'code' => 'ai_unavailable',
                'message' => 'No se pudo obtener una respuesta ahora. Intenta nuevamente.',
            ], 502);
        }
    }
}
