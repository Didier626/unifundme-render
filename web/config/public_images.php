<?php

return [
    // A dedicated disk can point to durable object storage without moving KYC
    // or private documents onto a public bucket. Local remains the dev default.
    'disk' => env('PUBLIC_IMAGES_DISK', 'public'),
];
