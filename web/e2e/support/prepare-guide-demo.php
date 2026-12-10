<?php

// Runs only inside the isolated Playwright runtime validated by bootstrap.php.
$app = require __DIR__.'/bootstrap.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$status = Illuminate\Support\Facades\Artisan::call('campaigns:prepare-guide-demo', [
    'ownerEmail' => 'owner@example.test', '--refresh-story' => true,
]);
if ($status !== 0) {
    throw new RuntimeException('Guide demo preparation failed.');
}
echo json_encode(App\Models\Campaign::where('slug', 'like', 'guide-demo-%')->orderBy('title')->get(['id', 'title']), JSON_THROW_ON_ERROR);
