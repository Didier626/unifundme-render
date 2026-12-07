<?php

namespace Tests\Feature;

use App\Models\{Campaign, Category, EntrepreneurProfile, Investment, InvestorProfile, Notification, User};
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\{Auth, DB, Storage};
use Illuminate\Support\Str;
use Tests\TestCase;

class CampaignMilestonesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $this->seed();
        Storage::fake('local');Storage::fake('public');
    }

    private function user(string $role='entrepreneur'): User
    {
        $user=User::create(['email'=>Str::uuid().'@example.test','email_verified'=>true]);$user->assignRole($role);
        if($role==='entrepreneur')EntrepreneurProfile::create(['user_id'=>$user->id,'first_name'=>'Owner','last_name'=>'Test']);
        if($role==='investor')InvestorProfile::create(['user_id'=>$user->id,'first_name'=>'Donor','last_name'=>'Test','max_investment'=>2000]);
        return $user;
    }

    private function login(?User $user): static
    {
        Auth::forgetGuards();return $this->withToken($user?$user->createToken('test')->plainTextToken:'');
    }

    private function campaign(User $owner,string $status='published'): Campaign
    {
        return Campaign::create(['creator_id'=>$owner->id,'category_id'=>Category::first()->id,'title'=>'Actual milestones','slug'=>(string)Str::uuid(),'goal_amount'=>1000,'status'=>$status,'end_date'=>now()->addDays(30)]);
    }

    private function path(Campaign $campaign): string
    {
        return '/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/milestones';
    }

    public function test_owner_manages_actual_milestones_and_other_accounts_cannot_mutate_them(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner,'draft');$base=$this->path($campaign);
        $item=$this->login($owner)->postJson($base,['title'=>'Validate prototype','description'=>'Lab tests','targetDate'=>'2027-01-15','status'=>'in_progress','progressPercentage'=>35])->assertCreated()->json('data');
        $this->getJson($base)->assertOk()->assertJsonPath('data.0.id',$item['id'])->assertJsonPath('data.0.progressPercentage',35);
        $this->patchJson($base.'/'.$item['id'],['title'=>'Updated prototype','description'=>null,'targetDate'=>null,'sortOrder'=>null])->assertOk()->assertJsonPath('data.description',null)->assertJsonPath('data.targetDate',null);
        $other=$this->campaign($owner);
        $this->patchJson($this->path($other).'/'.$item['id'],['title'=>'Foreign association'])->assertNotFound();
        $this->login($this->user())->patchJson($base.'/'.$item['id'],['status'=>'completed'])->assertForbidden();
        $this->login($this->user('admin'))->postJson($base,['title'=>'No owner rights'])->assertForbidden();
        $this->login($owner)->deleteJson($base.'/'.$item['id'])->assertOk();
        $this->getJson($base)->assertOk()->assertJsonCount(0,'data');
    }

    public function test_completion_and_reopening_keep_progress_dates_and_notifications_consistent(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$donor=$this->user('investor');
        Investment::create(['investor_id'=>$donor->id,'campaign_id'=>$campaign->id,'amount'=>20]);
        $base=$this->path($campaign);
        $id=$this->login($owner)->postJson($base,['title'=>'Prototype completed','status'=>'completed','progressPercentage'=>12,'completedDate'=>'2026-01-12'])->assertCreated()->assertJsonPath('data.progressPercentage',100)->assertJsonPath('data.completedDate','2026-01-12')->json('data.id');
        $this->patchJson($base.'/'.$id,['status'=>'delayed'])->assertOk()->assertJsonPath('data.progressPercentage',0)->assertJsonPath('data.completedDate',null);
        $this->patchJson($base.'/'.$id,['status'=>'completed'])->assertOk()->assertJsonPath('data.progressPercentage',100)->assertJsonPath('data.completedDate',now()->toDateString());
        $this->patchJson($base.'/'.$id,['status'=>'completed'])->assertOk();
        $this->assertSame(1,Notification::where('user_id',$donor->id)->where('type_code','milestone_completed')->count());
        $this->patchJson($base.'/'.$id,['status'=>'pending','progressPercentage'=>0])->assertOk()->assertJsonPath('data.completedDate',null);
    }

    public function test_invalid_progress_and_dates_leave_the_original_milestone_unchanged(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $id=$this->login($owner)->postJson($base,['title'=>'Pending stage','progressPercentage'=>0])->assertCreated()->json('data.id');
        foreach([['status'=>'in_progress','progressPercentage'=>100],['status'=>'pending','progressPercentage'=>20],['progressPercentage'=>101],['completedDate'=>now()->addDay()->toDateString()],['sortOrder'=>2147483648]] as $invalid)$this->patchJson($base.'/'.$id,$invalid)->assertUnprocessable();
        $this->getJson($base)->assertOk()->assertJsonPath('data.0.status','pending')->assertJsonPath('data.0.progressPercentage',0)->assertJsonPath('data.0.completedDate',null);
    }

    public function test_repeating_a_creation_request_does_not_duplicate_or_overwrite_a_milestone(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $body=['clientId'=>(string)Str::uuid(),'title'=>'Stage saved once','status'=>'pending','progressPercentage'=>0,'targetDate'=>'2027-01-15'];
        $this->login($owner)->postJson($base,$body)->assertCreated()->assertJsonPath('data.id',$body['clientId']);
        $this->postJson($base,$body)->assertCreated()->assertJsonPath('data.id',$body['clientId']);
        $this->postJson($base,[...$body,'title'=>'Do not overwrite'])->assertConflict();
        $this->postJson($this->path($this->campaign($owner)),$body)->assertConflict();
        $this->assertDatabaseCount('campaign_milestones',1);
        $this->getJson($base)->assertOk()->assertJsonPath('data.0.title','Stage saved once');
    }

    public function test_automatic_order_does_not_overflow_after_the_largest_allowed_position(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $this->login($owner)->postJson($base,['title'=>'Last allowed position','sortOrder'=>2147483647])->assertCreated();
        $this->postJson($base,['title'=>'Automatically ordered stage'])->assertCreated()->assertJsonPath('data.sortOrder',2147483647);
    }

    public function test_contributions_do_not_complete_or_change_the_real_project_stages(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);
        $id=$this->login($owner)->postJson($this->path($campaign),['title'=>'Pending laboratory validation'])->assertCreated()->json('data.id');
        $donor=$this->user('investor');
        $this->login($donor)->postJson('/api/v1/investments',['campaignId'=>$campaign->id,'amount'=>1000])->assertCreated();
        $this->login(null)->getJson('/api/v1/campaigns/'.$campaign->id.'/milestones')->assertOk()->assertJsonCount(1,'data')->assertJsonPath('data.0.id',$id)->assertJsonPath('data.0.status','pending')->assertJsonPath('data.0.progressPercentage',0);
    }

    public function test_evidence_upload_retries_preserve_one_file_and_download_checks_campaign_visibility(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner,'draft');$base=$this->path($campaign);
        $id=$this->login($owner)->postJson($base,['title'=>'Laboratory evidence'])->assertCreated()->json('data.id');
        $uploadId=(string)Str::uuid();
        $body=['title'=>'Lab result','description'=>'First report','uploadId'=>$uploadId,'file'=>UploadedFile::fake()->createWithContent('report.pdf','%PDF-1.4 laboratory evidence')];
        $response=$this->post($base.'/'.$id.'/evidence',$body,['Accept'=>'application/json'])->assertOk()->assertJsonCount(1,'data.evidenceUrls')->assertJsonMissingPath('data.evidenceUrls.0.uploadFingerprint');
        $url=$response->json('data.evidenceUrls.0.url');
        $this->post($base.'/'.$id.'/evidence',$body,['Accept'=>'application/json'])->assertOk()->assertJsonCount(1,'data.evidenceUrls');
        $this->assertCount(1,Storage::disk('local')->allFiles('milestones'));
        $this->assertSame([],Storage::disk('public')->allFiles());
        $this->post($base.'/'.$id.'/evidence',[...$body,'title'=>'Different report'],['Accept'=>'application/json'])->assertConflict();
        $this->getJson($url)->assertOk()->assertDownload('report.pdf');
        $this->login($this->user('admin'))->getJson($url)->assertOk();
        $this->login($this->user())->getJson($url)->assertNotFound();
        $this->login(null)->getJson($url)->assertNotFound();
        $campaign->update(['status'=>'published']);
        $download=$this->getJson($url)->assertOk();$this->assertSame('%PDF-1.4 laboratory evidence',$download->streamedContent());
        $this->getJson('/api/v1/campaigns/'.$campaign->id.'/milestones')->assertOk()->assertJsonPath('data.0.evidenceUrls.0.url',$url)->assertDontSee('upload_fingerprint')->assertDontSee('uploadFingerprint');
        $campaign->update(['status'=>'suspended']);$this->getJson($url)->assertNotFound();
    }

    public function test_deleting_a_stage_keeps_its_updates_and_revokes_its_file_endpoint(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $id=$this->login($owner)->postJson($base,['title'=>'Stage to delete'])->assertCreated()->json('data.id');
        $update=$campaign->updates()->create(['author_id'=>$owner->id,'milestone_id'=>$id,'title'=>'Retained update','content'=>'Keep the log','is_public'=>true]);
        $url=$this->post($base.'/'.$id.'/evidence',['title'=>'Report','file'=>UploadedFile::fake()->create('report.pdf',1,'application/pdf')],['Accept'=>'application/json'])->assertOk()->json('data.evidenceUrls.0.url');
        $this->deleteJson($base.'/'.$id)->assertOk();
        $this->assertNull($update->fresh()->milestone_id);$this->assertSame('Keep the log',$update->fresh()->content);
        $this->getJson($url)->assertNotFound();
    }

    public function test_failed_evidence_reference_write_removes_only_the_new_file(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $id=$this->login($owner)->postJson($base,['title'=>'Keep existing evidence'])->assertCreated()->json('data.id');
        $this->post($base.'/'.$id.'/evidence',['title'=>'Original report','file'=>UploadedFile::fake()->create('first.pdf',1,'application/pdf')],['Accept'=>'application/json'])->assertOk();
        $files=Storage::disk('local')->allFiles('milestones');
        $armed=true;
        \App\Models\CampaignMilestone::updated(function()use(&$armed):void{if($armed)throw new \RuntimeException('Simulated reference failure');});
        try {
            $this->post($base.'/'.$id.'/evidence',['title'=>'Failed report','file'=>UploadedFile::fake()->create('second.pdf',1,'application/pdf')],['Accept'=>'application/json'])->assertStatus(500);
        } finally {$armed=false;}
        $this->assertSame($files,Storage::disk('local')->allFiles('milestones'));
        $this->getJson($base)->assertOk()->assertJsonCount(1,'data.0.evidenceUrls')->assertJsonPath('data.0.evidenceUrls.0.title','Original report');
    }
}
