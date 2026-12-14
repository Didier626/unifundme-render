<?php

namespace Tests\Feature;

use App\Models\Campaign;
use App\Models\Category;
use App\Models\Conversation;
use App\Models\InvestorProfile;
use App\Models\User;
use App\Services\PublicImageStorage;
use Aws\Result;
use GuzzleHttp\Promise\Create;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use League\Flysystem\AwsS3V3\AwsS3V3Adapter;
use RuntimeException;
use Tests\TestCase;

class PublicImageStorageTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
        config(['public_images.disk' => 'durable_images',
            'filesystems.disks.durable_images' => ['driver' => 'local', 'url' => 'https://media.example.test', 'visibility' => 'public']]);
        Storage::fake('durable_images', ['url' => 'https://media.example.test']);
        Storage::fake('public');
        Storage::fake('local');
        $this->user = User::create(['email' => Str::uuid().'@example.test'])->fresh();
        $this->user->assignRole('investor');
        InvestorProfile::create(['user_id' => $this->user->id, 'first_name' => 'Persona', 'last_name' => 'Prueba']);
        $this->actingAs($this->user, 'sanctum');
    }

    private function image(string $name = 'avatar.png'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1kAAAAASUVORK5CYII='));
    }

    public function test_profile_upload_uses_selected_disk_and_is_shared_between_clients(): void
    {
        $response = $this->post('/api/v1/investors/me/profile/avatar', ['file' => $this->image()], ['Accept' => 'application/json'])->assertOk();
        $url = $response->json('data.avatarUrl');
        $this->assertStringStartsWith('https://media.example.test/profiles/', $url);
        $this->getJson('/api/v1/investors/me/profile')->assertOk()->assertJsonPath('data.avatarUrl', $url);
        $this->assertCount(1, Storage::disk('durable_images')->allFiles());
        $this->assertCount(0, Storage::disk('public')->allFiles());
        $this->assertCount(0, Storage::disk('local')->allFiles());
    }

    public function test_retry_is_idempotent_and_avatar_does_not_replace_cover(): void
    {
        $route = '/api/v1/investors/me/profile/';
        $first = $this->post($route.'avatar', ['file' => $this->image()], ['Accept' => 'application/json'])->assertOk()->json('data.avatarUrl');
        $second = $this->post($route.'avatar', ['file' => $this->image()], ['Accept' => 'application/json'])->assertOk()->json('data.avatarUrl');
        $this->assertSame($first, $second);
        $cover = $this->post($route.'cover', ['file' => $this->image()], ['Accept' => 'application/json'])->assertOk()->json('data');
        $this->assertSame($first, $cover['avatarUrl']);
        $this->assertStringContainsString('/cover_url/', $cover['coverUrl']);
        $this->assertCount(2, Storage::disk('durable_images')->allFiles());
    }

    public function test_chat_reads_the_other_participants_uploaded_avatar(): void
    {
        $photo = $this->post('/api/v1/investors/me/profile/avatar', ['file' => $this->image()], ['Accept' => 'application/json'])->assertOk()->json('data.avatarUrl');
        $other = User::create(['email' => Str::uuid().'@example.test'])->fresh();
        $other->assignRole('investor');
        Conversation::create(['user_one_id' => $this->user->id, 'user_two_id' => $other->id]);
        $this->actingAs($other, 'sanctum');
        $this->getJson('/api/v1/chat/conversations')->assertOk()->assertJsonPath('data.0.otherUser.avatar', $photo);
    }

    public function test_campaign_cover_uses_durable_disk_and_remains_readable_from_public_api(): void
    {
        $this->user->assignRole('entrepreneur');
        $campaign = Campaign::create(['creator_id' => $this->user->id, 'category_id' => Category::first()->id,
            'title' => 'Imagen compartida', 'slug' => (string) Str::uuid(), 'goal_amount' => 1000, 'status' => 'draft']);
        $url = $this->post('/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/cover', ['file' => $this->image('cover.png')], ['Accept' => 'application/json'])->assertOk()->json('data.coverImageUrl');
        $this->assertStringStartsWith('https://media.example.test/campaigns/', $url);
        $campaign->update(['status' => 'published', 'end_date' => now()->addMonth()]);
        $this->getJson('/api/v1/campaigns/public/'.$campaign->id)->assertOk()->assertJsonPath('data.coverImageUrl', $url);
    }

    public function test_invalid_upload_does_not_replace_an_existing_photo(): void
    {
        $this->user->investor->update(['avatar_url' => 'https://media.example.test/previous.jpg']);
        $this->post('/api/v1/investors/me/profile/avatar', ['file' => UploadedFile::fake()->createWithContent('bad.png', 'not an image')->mimeType('text/plain')], ['Accept' => 'application/json'])->assertUnprocessable();
        $this->assertSame('https://media.example.test/previous.jpg', $this->user->investor->fresh()->avatar_url);
        $this->assertCount(0, Storage::disk('durable_images')->allFiles());
    }

    public function test_missing_s3_credentials_fail_before_building_the_adapter(): void
    {
        config(['public_images.disk' => 'public_images_s3', 'filesystems.disks.public_images_s3.key' => null]);
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Falta la configuración');
        PublicImageStorage::diskName();
    }

    public function test_check_command_builds_the_real_s3_adapter_without_network_calls(): void
    {
        config(['public_images.disk' => 'public_images_s3',
            'filesystems.disks.public_images_s3.key' => 'synthetic-test-key',
            'filesystems.disks.public_images_s3.secret' => 'synthetic-test-secret',
            'filesystems.disks.public_images_s3.bucket' => 'synthetic-test-bucket',
            'filesystems.disks.public_images_s3.endpoint' => 'https://s3.example.test',
            'filesystems.disks.public_images_s3.url' => 'https://media.example.test']);
        $this->assertInstanceOf(AwsS3V3Adapter::class, Storage::disk(PublicImageStorage::diskName())->getAdapter());
        $this->artisan('images:check')->expectsOutputToContain('No se comprobaron credenciales')->assertExitCode(0);
        $commands = [];
        $client = Storage::disk('public_images_s3')->getClient();
        $client->getHandlerList()->setHandler(function ($command, $request) use (&$commands) {
            $commands[] = $command->getName();
            $this->assertArrayNotHasKey('ACL', $command->toArray());
            $this->assertFalse($request->hasHeader('x-amz-acl'));

            return Create::promiseFor(new Result(['@metadata' => ['statusCode' => 200]]));
        });
        $this->assertTrue(Storage::disk('public_images_s3')->put('profiles/check.png', 'synthetic bytes', PublicImageStorage::writeOptions()));
        $stream = fopen('php://temp/maxmemory:1048576', 'w+');
        try {
            fseek($stream, 18 * 1024 * 1024 - 1);
            fwrite($stream, 'x');
            rewind($stream);
            $this->assertTrue(Storage::disk('public_images_s3')->put('updates/large.webm', $stream, PublicImageStorage::writeOptions()));
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }
        $this->assertSame(['PutObject', 'PutObject'], $commands);
        config(['filesystems.disks.public_images_s3.url' => 'http://media.example.test']);
        $this->artisan('images:check')->expectsOutputToContain('Configuración incompleta')->assertExitCode(1);
    }

    public function test_storage_failure_preserves_the_previous_profile_url(): void
    {
        $this->user->investor->update(['avatar_url' => 'https://media.example.test/previous.jpg']);
        $disk = \Mockery::mock(Filesystem::class);
        $disk->shouldReceive('exists')->once()->andReturn(false);
        $disk->shouldReceive('putFileAs')->once()->andReturn(false);
        Storage::set('durable_images', $disk);
        $this->post('/api/v1/investors/me/profile/avatar', ['file' => $this->image()], ['Accept' => 'application/json'])->assertServerError();
        $this->assertSame('https://media.example.test/previous.jpg', $this->user->investor->fresh()->avatar_url);
    }

    public function test_public_update_uses_s3_selected_disk_and_private_update_stays_local(): void
    {
        $this->user->assignRole('entrepreneur');
        $campaign = Campaign::create(['creator_id' => $this->user->id, 'category_id' => Category::first()->id,
            'title' => 'Avances con imagen', 'slug' => (string) Str::uuid(), 'goal_amount' => 1000, 'status' => 'published']);
        $route = '/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/updates';
        $public = $this->post($route, ['title' => 'Avance público', 'content' => 'Compartimos una imagen del avance.', 'isPublic' => '1', 'file' => $this->image()], ['Accept' => 'application/json'])->assertCreated();
        $this->assertStringStartsWith('https://media.example.test/updates/', $public->json('data.attachments.0.url'));
        $this->assertCount(1, Storage::disk('durable_images')->allFiles());
        $private = $this->post($route, ['title' => 'Avance privado', 'content' => 'Este archivo es para participantes.', 'isPublic' => '0', 'file' => $this->image()], ['Accept' => 'application/json'])->assertCreated();
        $this->assertStringContainsString('/attachments/', $private->json('data.attachments.0.url'));
        $this->assertStringNotContainsString('media.example.test', $private->json('data.attachments.0.url'));
        $this->assertCount(1, Storage::disk('local')->allFiles());
        $this->assertCount(1, Storage::disk('durable_images')->allFiles());
    }
}
