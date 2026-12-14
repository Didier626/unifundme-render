<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;

final class AiProvider
{
    public const FREE_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

    public function configuration(bool $campaign): ?array
    {
        $token = config('services.cloudflare_ai.token');
        $account = config('services.cloudflare_ai.account_id');
        $model = config('services.cloudflare_ai.'.($campaign ? 'campaign_model' : 'support_model'));
        if (! filter_var(config('ai.free_tier_confirmed'), FILTER_VALIDATE_BOOLEAN)
            || ! is_string($token) || trim($token) === '' || trim($token) === 'tu_api_key_aqui' || preg_match('/[\x00-\x20\x7f]/', trim($token))
            || ! is_string($account) || ! preg_match('/^[a-f0-9]{32}$/Di', $account)
            || $model !== self::FREE_MODEL) {
            return null;
        }

        return ['token' => trim($token), 'url' => 'https://api.cloudflare.com/client/v4/accounts/'.$account.'/ai/v1/chat/completions', 'model' => $model];
    }

    public function request(array $configuration, array $messages, bool $campaign)
    {
        // One request only. No redirects, tools, fallback provider or automatic retry.
        return Http::withToken($configuration['token'])->acceptJson()
            ->connectTimeout(5)->timeout(45)->withOptions(['allow_redirects' => false])
            ->post($configuration['url'], ['model' => $configuration['model'], 'messages' => $messages,
                'temperature' => 0.2, 'stream' => false,
                'options' => ['rejectIfBusy' => true],
                'max_tokens' => $campaign ? 1200 : 400]);
    }
}
