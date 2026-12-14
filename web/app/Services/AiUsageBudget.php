<?php

namespace App\Services;

use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

final class AiUsageBudget
{
    public static function midnightRetry(): int
    {
        $now = now('UTC');

        return max(1, (int) ceil($now->diffInSeconds($now->copy()->addDay()->startOfDay())));
    }

    public function reserve(Request $request): void
    {
        $today = now('UTC')->toDateString();
        $scopes = ['global' => max(0, (int) config('ai.daily_requests', 100))];
        // Store HMAC identifiers only. No prompts, draft, token or raw IP in SQL.
        $secret = (string) config('app.key');
        $scopes['ip:'.hash_hmac('sha256', (string) $request->ip(), $secret)] = max(0, (int) config('ai.ip_daily_requests', 50));
        $user = $request->user('sanctum');
        if ($user && $user->is_active) {
            $scopes['user:'.hash_hmac('sha256', $user->id, $secret)] = max(0, (int) config('ai.user_daily_requests', 50));
        }
        try {
            DB::transaction(function () use ($today, $scopes): void {
                $rows = [];
                // The global row is always first: simultaneous requests serialize
                // for this brief reservation, never during the provider call.
                foreach ($scopes as $scope => $limit) {
                    $key = $today.':'.$scope;
                    DB::table('ai_usage_counters')->insertOrIgnore(['key' => $key, 'day' => $today, 'requests' => 0, 'updated_at' => now()]);
                    $row = DB::table('ai_usage_counters')->where('key', $key)->lockForUpdate()->first();
                    if (! $row || $row->requests >= $limit) {
                        throw new HttpResponseException(response()->json([
                            'code' => 'ai_daily_limit',
                            'message' => 'Se alcanzó el límite diario de consultas. Podrás consultar de nuevo cuando se renueve la cuota.',
                        ], 429)->header('Retry-After', (string) self::midnightRetry()));
                    }
                    $rows[] = $key;
                }
                foreach ($rows as $key) {
                    DB::table('ai_usage_counters')->where('key', $key)->increment('requests', 1, ['updated_at' => now()]);
                }
            }, attempts: 3);
        } catch (HttpResponseException $e) {
            throw $e;
        } catch (\Throwable $e) {
            Log::warning('AI quota unavailable.', ['exception' => get_class($e)]);
            throw new HttpResponseException(response()->json(['code' => 'ai_unavailable',
                'message' => 'El asistente no está disponible ahora. Intenta nuevamente.'], 503));
        }
    }
}
