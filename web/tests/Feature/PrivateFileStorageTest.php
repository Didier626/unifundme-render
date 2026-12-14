<?php

namespace Tests\Feature;

use App\Models\Campaign;
use App\Models\CampaignDocument;
use App\Models\CampaignMilestone;
use App\Models\Category;
use App\Models\EntrepreneurProfile;
use App\Models\InvestorProfile;
use App\Models\User;
use App\Services\PrivateFileLinks;
use App\Services\PrivateFileStorage;
use Aws\Result;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use League\Flysystem\AwsS3V3\AwsS3V3Adapter;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

class PrivateFileStorageTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private array $settings;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
        $this->settings = ['driver' => 's3', 'key' => 'synthetic-private-key', 'secret' => 'synthetic-private-secret',
            'bucket' => 'synthetic-private-bucket', 'region' => 'auto', 'endpoint' => 'https://s3.example.test',
            'use_path_style_endpoint' => false, 'visibility' => 'private', 'throw' => true];
        config(['private_files.disk' => 'private_files_s3', 'filesystems.disks.private_files_s3' => $this->settings]);
        Storage::fake('private_files_s3');
        Storage::fake('local');
        Storage::fake('public');
        Storage::fake('public_images_s3');
        $this->owner = $this->user();
        EntrepreneurProfile::create(['user_id' => $this->owner->id, 'first_name' => 'Persona', 'last_name' => 'Prueba']);
    }

    private function user(string $role = 'entrepreneur'): User
    {
        $user = User::create(['email' => Str::uuid().'@example.test'])->fresh();
        $user->assignRole($role);

        return $user;
    }

    private function login(?User $user): static
    {
        Auth::forgetGuards();

        return $this->withToken($user ? $user->createToken('test')->plainTextToken : '');
    }

    private function campaign(string $status = 'draft'): Campaign
    {
        return Campaign::create(['creator_id' => $this->owner->id, 'category_id' => Category::first()->id,
            'title' => 'Proyecto privado', 'slug' => (string) Str::uuid(), 'goal_amount' => 1000, 'status' => $status]);
    }

    private function uploadDocument(Campaign $campaign, array $extra = [])
    {
        return $this->login($this->owner)->post('/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/documents',
            ['file' => UploadedFile::fake()->createWithContent('informe.pdf', '%PDF-1.4 private document'), ...$extra], ['Accept' => 'application/json']);
    }

    private function kycFiles(): array
    {
        return ['idDocument' => UploadedFile::fake()->createWithContent('identidad.pdf', '%PDF-1.4 synthetic identity'),
            'faceVideo' => UploadedFile::fake()->create('rostro.mp4', 1, 'video/mp4')];
    }

    public function test_kyc_both_files_are_remote_and_a_browser_gets_only_signed_application_urls(): void
    {
        $response = $this->login($this->owner)->post('/api/v1/entrepreneurs/me/kyc', $this->kycFiles(), ['Accept' => 'application/json'])->assertOk();
        $documents = $response->json('data.verificationDocuments');
        $this->assertCount(2, Storage::disk('private_files_s3')->allFiles('kyc'));
        foreach ($documents as $doc) {
            $this->assertStringContainsString('/api/v1/private-files/kyc/', $doc['url']);
            $this->assertStringContainsString('signature=', $doc['url']);
            $this->assertStringNotContainsString('cloudflarestorage', $doc['url']);
            $this->head($doc['url'])->assertOk()->assertHeader('Cache-Control', 'no-store, private');
        }
        $this->assertSame([], Storage::disk('local')->allFiles());
        $this->assertSame([], Storage::disk('public')->allFiles());
        $this->assertSame([], Storage::disk('public_images_s3')->allFiles());
        $url = $documents[0]['url'];
        $this->login(null)->get($url)->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertSame('%PDF-1.4 synthetic identity', $this->get($url)->streamedContent());
        $this->get(parse_url($url, PHP_URL_PATH))->assertForbidden();
        $this->travel(16)->minutes();
        $this->get($url)->assertForbidden();
    }

    public function test_remote_document_retry_keeps_one_object_and_revokes_the_link_after_record_deletion(): void
    {
        $campaign = $this->campaign();
        $uploadId = (string) Str::uuid();
        $first = $this->uploadDocument($campaign, ['uploadId' => $uploadId])->assertCreated();
        $this->uploadDocument($campaign, ['uploadId' => $uploadId])->assertCreated()->assertJsonPath('data.id', $first->json('data.id'));
        $this->assertCount(1, Storage::disk('private_files_s3')->allFiles('documents'));
        $link = $first->json('data.file_url');
        $this->login(null)->get($link)->assertOk();
        CampaignDocument::findOrFail($first->json('data.id'))->delete();
        $this->get($link)->assertNotFound();
    }

    public function test_signed_download_is_revoked_when_the_issuing_viewer_loses_access(): void
    {
        $campaign = $this->campaign();
        $doc = CampaignDocument::findOrFail($this->uploadDocument($campaign)->assertCreated()->json('data.id'));
        $admin = $this->user('admin');
        $this->actingAs($admin, 'sanctum');
        $link = PrivateFileLinks::documentData($doc)['file_url'];
        $this->login(null)->get($link)->assertOk();
        $admin->roles()->detach();
        $this->get($link)->assertForbidden();
        $this->actingAs($this->owner, 'sanctum');
        $link = PrivateFileLinks::documentData($doc)['file_url'];
        $this->owner->update(['is_active' => false]);
        $this->login(null)->get($link)->assertForbidden();
    }

    public function test_unsigned_scope_forgery_and_removed_kyc_references_cannot_read_objects(): void
    {
        $response = $this->login($this->owner)->post('/api/v1/entrepreneurs/me/kyc', $this->kycFiles(), ['Accept' => 'application/json'])->assertOk();
        $url = $response->json('data.verificationDocuments.0.url');
        $this->login(null)->get($url.'&viewer='.Str::uuid())->assertForbidden();
        $this->owner->entrepreneur->update(['verification_documents' => []]);
        $this->get($url)->assertNotFound();
        // Even a deliberately signed arbitrary path is not a registered resource.
        $arbitrary = URL::temporarySignedRoute('private.file', now()->addMinute(), ['path' => 'kyc/missing.pdf',
            'viewer' => $this->owner->id, 'profile' => $this->owner->entrepreneur->id, 'kind' => 'entrepreneur']);
        $this->get($arbitrary)->assertNotFound();
    }

    public function test_investor_kyc_link_keeps_its_own_profile_scope(): void
    {
        $investor = $this->user('investor');
        $profile = InvestorProfile::create(['user_id' => $investor->id, 'verification_documents' => [['url' => '/api/v1/private-files/kyc/investor.pdf']]]);
        Storage::disk('private_files_s3')->put('kyc/investor.pdf', '%PDF-1.4 investor identity');
        $this->actingAs($investor, 'sanctum');
        $link = PrivateFileLinks::profileData($profile)['verification_documents'][0]['url'];
        $this->login(null)->get($link)->assertOk();
        $profile->delete();
        $this->get($link)->assertNotFound();
    }

    public function test_existing_local_files_remain_compatible_but_new_files_never_fall_back_to_local(): void
    {
        $campaign = $this->campaign();
        Storage::disk('local')->put('documents/old.pdf', '%PDF-1.4 legacy');
        $document = $campaign->documents()->create(['file_url' => '/api/v1/private-files/documents/old.pdf', 'original_name' => 'old.pdf', 'mime_type' => 'application/pdf', 'file_size_bytes' => 15]);
        $this->actingAs($this->owner, 'sanctum');
        $link = PrivateFileLinks::documentData($document)['file_url'];
        $this->login(null)->get($link)->assertOk();
        $this->uploadDocument($campaign)->assertCreated();
        $this->assertSame(['documents/old.pdf'], Storage::disk('local')->allFiles());
        $this->assertCount(1, Storage::disk('private_files_s3')->allFiles());
    }

    public function test_remote_read_survives_loss_of_local_files_and_recreation_of_the_adapter(): void
    {
        $first = $this->uploadDocument($this->campaign())->assertCreated();
        $remote = Storage::disk('private_files_s3');
        $root = $remote->path('');
        Storage::fake('local');
        Storage::forgetDisk('private_files_s3');
        Storage::set('private_files_s3', Storage::build(['driver' => 'local', 'root' => $root]));
        $download = $this->login(null)->get($first->json('data.file_url'))->assertOk();
        $this->assertSame('%PDF-1.4 private document', $download->streamedContent());
    }

    public function test_private_updates_require_authentication_and_current_campaign_access(): void
    {
        $campaign = $this->campaign('published');
        $created = $this->login($this->owner)->post('/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/updates', [
            'title' => 'Avance privado', 'content' => 'Solo para el equipo autorizado.', 'isPublic' => '0',
            'file' => UploadedFile::fake()->createWithContent('avance.pdf', '%PDF-1.4 update')], ['Accept' => 'application/json'])->assertCreated();
        $url = $created->json('data.attachments.0.url');
        $this->get($url)->assertOk()->assertDownload('avance.pdf');
        $this->assertCount(1, Storage::disk('private_files_s3')->allFiles('updates'));
        $this->login(null)->getJson($url)->assertUnauthorized();
        $this->login($this->user('investor'))->getJson($url)->assertForbidden();
        $this->getJson('/api/v1/campaigns/'.$campaign->id.'/updates')->assertOk()->assertJsonCount(0, 'data');
        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_remote_milestone_evidence_preserves_publication_and_private_authorization_rules(): void
    {
        $campaign = $this->campaign();
        $milestone = CampaignMilestone::create(['campaign_id' => $campaign->id, 'title' => 'Etapa', 'status' => 'pending', 'progress_percentage' => 0]);
        $route = '/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/milestones/'.$milestone->id.'/evidence';
        $response = $this->login($this->owner)->post($route, ['title' => 'Informe',
            'file' => UploadedFile::fake()->createWithContent('etapa.pdf', '%PDF-1.4 milestone')], ['Accept' => 'application/json'])->assertOk();
        $url = $response->json('data.evidenceUrls.0.url');
        $this->assertCount(1, Storage::disk('private_files_s3')->allFiles('milestones'));
        $this->login(null)->get($url)->assertNotFound();
        $campaign->update(['status' => 'published']);
        $this->assertSame('%PDF-1.4 milestone', $this->get($url)->assertOk()->streamedContent());
        $campaign->update(['status' => 'suspended']);
        $this->get($url)->assertNotFound();
    }

    public function test_remote_campaign_documents_only_become_public_after_explicit_admin_approval(): void
    {
        $campaign = $this->campaign('published');
        $response = $this->uploadDocument($campaign)->assertCreated();
        $document = CampaignDocument::findOrFail($response->json('data.id'));
        $route = '/api/v1/campaigns/public/'.$campaign->id.'/documents';
        $this->login(null)->getJson($route)->assertOk()->assertJsonCount(0, 'data');
        $this->login($this->user('admin'))->patchJson('/api/v1/admin/campaigns/'.$campaign->id.'/documents/'.$document->id.'/review',
            ['status' => 'approved', 'isPublic' => true])->assertOk();
        $public = $this->login(null)->getJson($route)->assertOk()->assertJsonCount(1, 'data');
        $url = $public->json('data.0.fileUrl');
        $this->get($url)->assertOk()->assertDownload('informe.pdf');
        $document->refresh()->update(['is_public' => false]);
        $this->get($url)->assertNotFound();
        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_head_and_range_requests_support_private_pdf_and_video_previews(): void
    {
        $first = $this->uploadDocument($this->campaign())->assertCreated();
        $url = $first->json('data.file_url');
        $head = $this->login(null)->head($url)->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertSame('', $head->getContent());
        $this->assertSame('25', $head->headers->get('Content-Length'));
        $get = $this->get($url, ['Range' => 'bytes=0-3'])->assertStatus(206)->assertHeader('Content-Range', 'bytes 0-3/25');
        $this->assertSame('%PDF', $get->streamedContent());
        $suffix = $this->get($url, ['Range' => 'bytes=-8'])->assertStatus(206);
        $this->assertSame('document', $suffix->streamedContent());
        $this->get($url, ['Range' => 'bytes=99-100'])->assertStatus(416)->assertHeader('Content-Range', 'bytes */25');
        $this->get($url, ['Range' => 'bytes=wrong'])->assertStatus(416);
    }

    public function test_invalid_file_type_is_rejected_before_any_remote_write(): void
    {
        $this->login($this->owner)->post('/api/v1/entrepreneurs/me/kyc', [
            'idDocument' => UploadedFile::fake()->create('identity.exe', 1, 'application/octet-stream'),
            'faceVideo' => UploadedFile::fake()->create('face.jpg', 1, 'image/jpeg')], ['Accept' => 'application/json'])->assertUnprocessable();
        $this->assertSame([], Storage::disk('private_files_s3')->allFiles());
    }

    public function test_missing_secret_and_public_bucket_reuse_are_rejected_before_sdk_network_access(): void
    {
        foreach ([['PRIVATE', ['secret' => null]], ['PUBLIC', ['url' => 'https://public.example.test']], ['HTTP', ['endpoint' => 'http://s3.example.test']],
            ['CREDENTIAL_URL', ['endpoint' => 'https://user:secret@s3.example.test']], ['PUBLIC_ACL', ['visibility' => 'public']]] as [$case, $override]) {
            config(['filesystems.disks.private_files_s3' => [...$this->settings, ...$override]]);
            try {
                PrivateFileStorage::diskName();
                $this->fail($case.' must be rejected');
            } catch (HttpException $e) {
                $this->assertSame(503, $e->getStatusCode());
                $this->assertStringNotContainsString('synthetic-private-secret', $e->getMessage());
            }
        }
        config(['filesystems.disks.private_files_s3' => $this->settings,
            'filesystems.disks.public_images_s3.bucket' => $this->settings['bucket'],
            'filesystems.disks.public_images_s3.endpoint' => $this->settings['endpoint']]);
        $this->artisan('private-files:check')->assertExitCode(1);
        config(['private_files.disk' => 'public']);
        $this->artisan('private-files:check')->assertExitCode(1);
    }

    public function test_an_unavailable_remote_read_never_serves_another_local_copy_or_exposes_the_provider_error(): void
    {
        $first = $this->uploadDocument($this->campaign())->assertCreated();
        $document = CampaignDocument::findOrFail($first->json('data.id'));
        Storage::disk('local')->put($document->documentPath(), 'wrong local copy');
        $broken = \Mockery::mock(Filesystem::class);
        $broken->shouldReceive('exists')->once()->andThrow(new \RuntimeException('synthetic-private-secret'));
        Storage::set('private_files_s3', $broken);
        $response = $this->login(null)->getJson($first->json('data.file_url'))->assertStatus(503);
        $response->assertDontSee('synthetic-private-secret')->assertDontSee('wrong local copy');
    }

    public function test_failed_second_kyc_upload_rolls_back_state_and_removes_only_the_new_first_file(): void
    {
        $profile = $this->owner->entrepreneur->fresh();
        $before = $profile->getAttributes();
        $actual = Storage::disk('private_files_s3');
        $mock = \Mockery::mock(Filesystem::class);
        $calls = 0;
        $mock->shouldReceive('putFileAs')->twice()->andReturnUsing(function ($directory, $file, $name, $options) use ($actual, &$calls) {
            if (++$calls === 2) {
                throw new \RuntimeException('synthetic-private-secret');
            }

            return $actual->putFileAs($directory, $file, $name, $options);
        });
        $mock->shouldReceive('delete')->once()->andReturnUsing(fn ($path) => $actual->delete($path));
        Storage::set('private_files_s3', $mock);
        $this->login($this->owner)->post('/api/v1/entrepreneurs/me/kyc', $this->kycFiles(), ['Accept' => 'application/json'])->assertStatus(503)->assertDontSee('synthetic-private-secret');
        $this->assertSame($before, $profile->fresh()->getAttributes());
        $this->assertSame([], $actual->allFiles());
    }

    public function test_failed_database_reference_rolls_back_remote_document_and_preserves_existing_file(): void
    {
        $campaign = $this->campaign();
        $first = $this->uploadDocument($campaign)->assertCreated();
        $files = Storage::disk('private_files_s3')->allFiles();
        $armed = true;
        CampaignDocument::created(function () use (&$armed): void {
            if ($armed) {
                throw new \RuntimeException('Simulated database failure');
            }
        });
        try {
            $this->uploadDocument($campaign)->assertStatus(500);
        } finally {
            $armed = false;
        }
        $this->assertSame($files, Storage::disk('private_files_s3')->allFiles());
        $this->assertDatabaseCount('campaign_documents', 1);
        $this->login(null)->get($first->json('data.file_url'))->assertOk();
    }

    public function test_real_s3_transport_delivers_private_bytes_through_laravel_without_redirecting(): void
    {
        $created = $this->uploadDocument($this->campaign())->assertCreated();
        $path = CampaignDocument::findOrFail($created->json('data.id'))->documentPath();
        Storage::forgetDisk('private_files_s3');
        $disk = Storage::disk('private_files_s3');
        $commands = [];
        $disk->getClient()->getHandlerList()->setHandler(function ($command) use (&$commands, $path) {
            $commands[] = $command->getName();
            $this->assertSame($path, $command['Key']);
            $this->assertContains($command->getName(), ['HeadObject', 'GetObject']);

            return Create::promiseFor(new Result(['ContentLength' => 25, 'ContentType' => 'application/pdf',
                'Body' => Utils::streamFor('%PDF-1.4 private document'), '@metadata' => ['statusCode' => 200]]));
        });
        $url = $created->json('data.file_url');
        $this->login(null)->head($url)->assertOk()->assertHeader('Content-Length', '25')->assertHeaderMissing('Location');
        $this->assertNotContains('GetObject', $commands);
        $response = $this->get($url, ['Range' => 'bytes=9-15'])->assertStatus(206)->assertHeaderMissing('Location');
        $this->assertSame('private', $response->streamedContent());
        $this->assertContains('GetObject', $commands);
    }

    public function test_real_s3_adapter_sends_no_unsupported_acl_even_for_large_private_videos(): void
    {
        Storage::forgetDisk('private_files_s3');
        $disk = Storage::disk('private_files_s3');
        $this->assertInstanceOf(AwsS3V3Adapter::class, $disk->getAdapter());
        $this->artisan('private-files:check')->assertExitCode(0);
        $commands = [];
        $disk->getClient()->getHandlerList()->setHandler(function ($command, $request) use (&$commands) {
            $commands[] = $command->getName();
            $this->assertArrayNotHasKey('ACL', $command->toArray());
            $this->assertFalse($request->hasHeader('x-amz-acl'));

            return Create::promiseFor(new Result(['@metadata' => ['statusCode' => 200]]));
        });
        $this->assertTrue($disk->put('kyc/identity.pdf', '%PDF-1.4 synthetic', PrivateFileStorage::writeOptions()));
        $stream = fopen('php://temp/maxmemory:1048576', 'w+');
        try {
            fseek($stream, 18 * 1024 * 1024 - 1);
            fwrite($stream, 'x');
            rewind($stream);
            $this->assertTrue($disk->put('kyc/face.mp4', $stream, PrivateFileStorage::writeOptions()));
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }
        $this->assertSame(['PutObject', 'PutObject'], $commands);
    }
}
