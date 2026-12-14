<?php

return [
    'free_tier_confirmed' => env('AI_FREE_TIER_CONFIRMED', false),
    'daily_requests' => env('AI_DAILY_REQUEST_LIMIT', 100),
    'user_daily_requests' => env('AI_USER_DAILY_REQUEST_LIMIT', 50),
    'ip_daily_requests' => env('AI_IP_DAILY_REQUEST_LIMIT', 50),
    'concurrent_requests' => 2,
    'history_characters' => 12000,
    'draft_characters' => 6000,
];
