<?php

namespace Tests\Feature;

use App\Models\{Campaign, CampaignUpdate, Category, EntrepreneurProfile, Investment, User};
use App\Services\{PrivateUpdateAttachments, SecurePrivateUpdateAttachments};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\{Auth, DB, Storage};
use Illuminate\Support\Str;
use Tests\TestCase;

class PrivateUpdateAttachmentsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
        Storage::fake('local');
        Storage::fake('public');
    }

    private function account(string $role = 'entrepreneur'): User
    {
        $user = User::create(['email' => Str::uuid().'@example.test']);
        $user->assignRole($role);
        if ($role === 'entrepreneur') {
            EntrepreneurProfile::create(['user_id' => $user->id, 'first_name' => 'Owner', 'last_name' => 'Test']);
        }

        return $user;
    }

    private function login(?User $user): static
    {
        Auth::forgetGuards();

        return $this->withToken($user ? $user->createToken('test')->plainTextToken : '');
    }

    private function campaign(User $owner): Campaign
    {
        return Campaign::create(['creator_id' => $owner->id, 'category_id' => Category::first()->id, 'title' => 'Attachment privacy', 'slug' => (string) Str::uuid(), 'goal_amount' => 1000, 'status' => 'published']);
    }

    private function createUpload(Campaign $campaign, bool $public = false)
    {
        return $this->post('/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/updates', [
            'title' => 'Progress with PDF', 'content' => 'Reserved progress report', 'isPublic' => $public ? '1' : '0',
            'file' => UploadedFile::fake()->create('report.pdf', 10, 'application/pdf'),
        ], ['Accept' => 'application/json'])->assertCreated();
    }

    private function legacy(Campaign $campaign, string $name = 'old.pdf', bool $public = false): CampaignUpdate
    {
        return $campaign->updates()->create(['author_id' => $campaign->creator_id, 'title' => 'Old progress', 'content' => 'Keep original content', 'is_public' => $public,
            'attachments' => [['name' => 'Original name.pdf', 'url' => '/storage/updates/'.$name, 'type' => 'document', 'custom' => ['keep' => true]]]]);
    }

    public function test_private_upload_is_only_on_private_disk_and_download_checks_the_current_identity(): void
    {
        $owner = $this->account();
        $campaign = $this->campaign($owner);
        $response = $this->login($owner)->createUpload($campaign);
        $url = $response->json('data.attachments.0.url');
        $update = CampaignUpdate::findOrFail($response->json('data.id'));
        $path = PrivateUpdateAttachments::path($update, basename($url));
        Storage::disk('local')->assertExists($path);
        $this->assertSame([], Storage::disk('public')->allFiles());
        $this->assertStringNotContainsString('signature=', $url);
        foreach ([$owner, $this->account('admin'), $this->account('super_admin')] as $allowed) {
            $download = $this->login($allowed)->getJson($url)->assertOk()->assertDownload('report.pdf');
            $download->assertHeader('X-Content-Type-Options', 'nosniff');
            $this->assertStringContainsString('no-store', $download->headers->get('Cache-Control'));
            $this->assertSame(Storage::disk('local')->get($path), $download->streamedContent());
        }
        $donor = $this->account('investor');
        Investment::create(['campaign_id' => $campaign->id, 'investor_id' => $donor->id, 'amount' => 10]);
        foreach ([$this->account(), $donor] as $outsider) {
            $this->login($outsider)->getJson($url)->assertForbidden();
        }
        $this->login(null)->getJson($url)->assertUnauthorized();
        $this->getJson('/api/v1/private-files/'.$path)->assertForbidden();
        $this->getJson('/storage/'.$path)->assertForbidden();
        $owner->update(['is_active' => false]);
        $this->login($owner)->getJson($url)->assertUnauthorized()->assertJsonPath('message', 'Usuario inactivo.');
    }

    public function test_a_revoked_token_cannot_reuse_the_download_url(): void
    {
        $owner = $this->account();
        $url = $this->login($owner)->createUpload($this->campaign($owner))->json('data.attachments.0.url');
        $owner->tokens()->delete();
        Auth::forgetGuards();
        $this->getJson($url)->assertUnauthorized();
    }

    public function test_files_cannot_be_read_through_another_campaign_update_or_file_name(): void
    {
        $owner = $this->account();
        $campaign = $this->campaign($owner);
        $response = $this->login($owner)->createUpload($campaign);
        $url = $response->json('data.attachments.0.url');
        $other = $this->campaign($owner);
        $this->getJson(str_replace($campaign->id, $other->id, $url))->assertNotFound();
        $this->getJson(dirname($url).'/missing.pdf')->assertNotFound();
        $this->getJson(dirname($url).'/%2e%2e')->assertNotFound();
        $second = $this->createUpload($campaign);
        $this->getJson(str_replace($response->json('data.id'), $second->json('data.id'), $url))->assertNotFound();
    }

    public function test_private_attachments_do_not_appear_in_public_logs_milestones_or_stories(): void
    {
        $owner = $this->account();
        $campaign = $this->campaign($owner);
        $milestone = $campaign->milestones()->create(['title' => 'Project stage']);
        $response = $this->login($owner)->createUpload($campaign);
        CampaignUpdate::findOrFail($response->json('data.id'))->update(['milestone_id' => $milestone->id]);
        $url = $response->json('data.attachments.0.url');
        foreach (['/api/v1/campaigns/'.$campaign->id.'/updates', '/api/v1/campaigns/'.$campaign->id.'/milestones', '/api/v1/campaigns/public/updates/recent'] as $endpoint) {
            $this->login(null)->getJson($endpoint)->assertOk()->assertDontSee($url)->assertDontSee('Reserved progress report');
        }
        $this->login($owner)->getJson('/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/updates')->assertOk()->assertJsonPath('data.0.attachments.0.url', $url);
    }

    public function test_public_uploads_keep_their_existing_storage_links_and_public_feed_contract(): void
    {
        $owner = $this->account();
        $campaign = $this->campaign($owner);
        $url = $this->login($owner)->createUpload($campaign, true)->json('data.attachments.0.url');
        $this->assertStringStartsWith('/storage/updates/', $url);
        Storage::disk('public')->assertExists(substr($url, strlen('/storage/')));
        $this->assertSame([], Storage::disk('local')->allFiles());
        $this->login(null)->getJson('/api/v1/campaigns/'.$campaign->id.'/updates')->assertOk()->assertJsonPath('data.0.attachments.0.url', $url);
        $this->getJson('/api/v1/campaigns/public/updates/recent')->assertOk()->assertJsonPath('data.0.stories.0.attachments.0.url', $url);
    }

    public function test_private_creation_rejects_pasted_file_urls_and_allows_text_attachments(): void
    {
        $owner = $this->account();
        $campaign = $this->campaign($owner);
        $this->login($owner);
        $endpoint = '/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/updates';
        foreach (['/storage/updates/old.pdf', 'https://external.example.test/file.pdf', '/api/v1/private-files/kyc/secret.pdf'] as $url) {
            $this->postJson($endpoint, ['title' => 'Private report', 'content' => 'Reserved', 'isPublic' => false, 'attachments' => [['url' => $url]]])->assertUnprocessable()->assertJsonValidationErrors('attachments');
        }
        $this->assertDatabaseCount('campaign_updates', 0);
        $this->postJson($endpoint, ['title' => 'Private report', 'content' => 'Reserved', 'isPublic' => false, 'attachments' => [['type' => 'text', 'text' => 'Private note']]])->assertCreated()->assertJsonPath('data.attachments.0.text', 'Private note');
    }

    public function test_dry_run_leaves_references_and_files_unchanged_and_private_responses_hide_legacy_urls(): void
    {
        $owner = $this->account();
        $campaign = $this->campaign($owner);
        $update = $this->legacy($campaign);
        $before = $update->getRawOriginal('attachments');
        Storage::disk('public')->put('updates/old.pdf', 'Reserved original bytes');
        $this->artisan('campaigns:secure-private-attachments', ['--dry-run' => true])->assertSuccessful();
        $this->assertSame($before, $update->fresh()->getRawOriginal('attachments'));
        $this->assertSame([], Storage::disk('local')->allFiles());
        Storage::disk('public')->assertExists('updates/old.pdf');
        $url = PrivateUpdateAttachments::url($update, 'old.pdf');
        $this->login($owner)->getJson('/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/updates')->assertOk()->assertJsonPath('data.0.attachments.0.url', $url)->assertDontSee('/storage/updates/old.pdf', false);
        $this->getJson($url)->assertNotFound(); // Never fall back to the public disk.
    }

    public function test_migration_preserves_shared_private_files_metadata_and_timestamps_and_is_repeatable(): void
    {
        $owner = $this->account();
        $campaign = $this->campaign($owner);
        $first = $this->legacy($campaign);
        $second = $this->legacy($campaign);
        $visible = $this->legacy($campaign, 'public.pdf', true);
        $visibleBefore = $visible->fresh()->getAttributes();
        $before = $first->fresh()->getAttributes();
        Storage::disk('public')->put('updates/old.pdf', 'Reserved original bytes');
        Storage::disk('public')->put('updates/public.pdf', 'Public bytes');
        $result = app(SecurePrivateUpdateAttachments::class)->migrate(false);
        $this->assertSame(2, $result['updates']);
        $this->assertSame(1, $result['removedCopies']);
        Storage::disk('local')->assertExists($result['backup']);
        $manifest = json_decode(Storage::disk('local')->get($result['backup']), true);
        $this->assertSame($before['attachments'], $manifest['updates'][$first->id]['before']);
        foreach ([$first, $second] as $update) {
            $update->refresh();
            $this->assertSame(['keep' => true], $update->attachments[0]['custom']);
            $this->assertSame('Original name.pdf', $update->attachments[0]['name']);
            $this->assertSame('Reserved original bytes', Storage::disk('local')->get(PrivateUpdateAttachments::path($update, 'old.pdf')));
            $download = $this->login($owner)->getJson($update->attachments[0]['url'])->assertOk();
            $this->assertSame('Reserved original bytes', $download->streamedContent());
        }
        $this->assertSame($before['updated_at'], $first->getAttributes()['updated_at']);
        $this->assertSame($before['content'], $first->content);
        $this->assertSame($visibleBefore, $visible->fresh()->getAttributes());
        Storage::disk('public')->assertMissing('updates/old.pdf');
        Storage::disk('public')->assertExists('updates/public.pdf');
        $again = app(SecurePrivateUpdateAttachments::class)->migrate(false);
        $this->assertSame(0, $again['updates']);
        $this->assertSame(0, $again['removedCopies']);
        $this->assertNull($again['backup']);
    }

    public function test_migration_can_resume_purging_after_references_were_updated(): void
    {
        $update = $this->legacy($this->campaign($this->account()));
        $url = PrivateUpdateAttachments::url($update, 'old.pdf');
        $update->update(['attachments' => [['url' => $url, 'name' => 'report.pdf']]]);
        Storage::disk('local')->put(PrivateUpdateAttachments::path($update, 'old.pdf'), 'Same bytes');
        Storage::disk('public')->put('updates/old.pdf', 'Same bytes');
        $result = app(SecurePrivateUpdateAttachments::class)->migrate(false);
        $this->assertSame(0, $result['updates']);
        $this->assertSame(1, $result['removedCopies']);
        Storage::disk('public')->assertMissing('updates/old.pdf');
    }

    public function test_migration_rejects_missing_files_conflicting_destinations_and_shared_public_references(): void
    {
        $campaign = $this->campaign($this->account());
        $update = $this->legacy($campaign);
        $before = $update->getRawOriginal('attachments');
        $this->artisan('campaigns:secure-private-attachments', ['--dry-run' => true])->assertFailed();
        $this->assertSame([], Storage::disk('local')->allFiles());
        Storage::disk('public')->put('updates/old.pdf', 'Original');
        $target = PrivateUpdateAttachments::path($update, 'old.pdf');
        Storage::disk('local')->put($target, 'Different destination');
        $this->artisan('campaigns:secure-private-attachments')->assertFailed();
        $this->assertSame('Different destination', Storage::disk('local')->get($target));
        Storage::disk('local')->delete($target);
        $this->legacy($campaign, 'old.pdf', true);
        $this->artisan('campaigns:secure-private-attachments')->assertFailed();
        Storage::disk('public')->assertExists('updates/old.pdf');
        $this->assertSame($before, $update->fresh()->getRawOriginal('attachments'));
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_migration_rejects_unmanaged_urls_and_path_traversal_without_touching_files(): void
    {
        $update = $this->legacy($this->campaign($this->account()));
        foreach (['/storage/updates/../secret.pdf', '/storage/updates/%2e%2e.pdf', 'https://other.example.test/storage/updates/file.pdf'] as $url) {
            $update->update(['attachments' => [['url' => $url]]]);
            $this->artisan('campaigns:secure-private-attachments')->assertFailed();
            $this->assertSame($url, $update->fresh()->attachments[0]['url']);
            $this->assertSame([], Storage::disk('local')->allFiles());
        }
    }

    public function test_private_upload_is_removed_if_saving_its_reference_fails(): void
    {
        $owner = $this->account();
        $campaign = $this->campaign($owner);
        $armed = true;
        CampaignUpdate::updated(function () use (&$armed): void {
            if ($armed) {
                throw new \RuntimeException('Simulated reference failure');
            }
        });
        try {
            $this->login($owner)->post('/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/updates', [
                'title' => 'Private upload', 'content' => 'Must roll back', 'isPublic' => '0',
                'file' => UploadedFile::fake()->create('report.pdf', 10, 'application/pdf'),
            ], ['Accept' => 'application/json'])->assertStatus(500);
        } finally {
            $armed = false;
        }
        $this->assertDatabaseCount('campaign_updates', 0);
        $this->assertSame([], Storage::disk('local')->allFiles());
        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_migration_does_not_update_references_or_remove_sources_if_backup_fails(): void
    {
        $update = $this->legacy($this->campaign($this->account()));
        $before = $update->fresh()->getAttributes();
        Storage::disk('public')->put('updates/old.pdf', 'Keep original bytes');
        $original = Storage::disk('local');
        $disk = \Mockery::mock(\Illuminate\Filesystem\FilesystemAdapter::class);
        $disk->shouldReceive('path')->andReturnUsing(fn ($path) => $original->path($path));
        $disk->shouldReceive('exists')->andReturnUsing(fn ($path) => $original->exists($path));
        $disk->shouldReceive('setVisibility')->andReturnUsing(fn ($path, $visibility) => $original->setVisibility($path, $visibility));
        $disk->shouldReceive('put')->andReturnUsing(fn ($path, $contents, $options) => str_starts_with($path, 'update-attachment-migrations/') ? false : $original->put($path, $contents, $options));
        Storage::set('local', $disk);
        $this->artisan('campaigns:secure-private-attachments')->assertFailed();
        $this->assertSame($before, $update->fresh()->getAttributes());
        Storage::disk('public')->assertExists('updates/old.pdf');
        $this->assertSame('Keep original bytes', $original->get(PrivateUpdateAttachments::path($update, 'old.pdf')));
    }
}
