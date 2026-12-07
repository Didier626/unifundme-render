<?php

namespace Tests\Feature;

use App\Models\{Campaign, CampaignFundingPlan, Category, EntrepreneurProfile, User};
use App\Services\FundingPlanBudget;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\{Auth, DB};
use Illuminate\Support\Str;
use Tests\TestCase;

class CampaignFundingPlanTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();$this->assertSame(':memory:',DB::connection()->getDatabaseName());$this->seed();
    }

    private function user(string $role='entrepreneur'): User
    {
        $user=User::create(['email'=>Str::uuid().'@example.test','email_verified'=>true]);$user->assignRole($role);
        if($role==='entrepreneur')EntrepreneurProfile::create(['user_id'=>$user->id,'first_name'=>'Owner','last_name'=>'Test','bio'=>str_repeat('Project description. ',3),'company_name'=>'Project QA','website'=>'https://example.test','linkedin_url'=>'https://example.test/profile','country'=>'Bolivia','identity_verified'=>true,'kyc_status'=>'approved']);
        return $user;
    }

    private function login(?User $user): static
    {
        Auth::forgetGuards();return $this->withToken($user?$user->createToken('test')->plainTextToken:'');
    }

    private function campaign(User $owner,string $status='draft',int $goal=1000): Campaign
    {
        return Campaign::create(['creator_id'=>$owner->id,'category_id'=>Category::first()->id,'title'=>'Actual budget','slug'=>(string)Str::uuid(),'goal_amount'=>$goal,'status'=>$status,'end_date'=>now()->addDays(30)]);
    }

    private function path(Campaign $campaign): string
    {
        return '/api/v1/entrepreneurs/me/campaigns/'.$campaign->id.'/funding-plan';
    }

    public function test_replacement_preserves_ids_supports_partial_budgets_reordering_and_empty_plans(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $items=[['id'=>(string)Str::uuid(),'category'=>'Laboratory','description'=>'Actual tests','amount'=>600,'percentage'=>1,'sortOrder'=>0],['id'=>(string)Str::uuid(),'category'=>'Transport','amount'=>300,'sortOrder'=>1]];
        $this->login($owner)->putJson($base,['fundingPlan'=>$items])->assertOk()->assertJsonPath('data.0.id',$items[0]['id'])->assertJsonPath('data.0.percentage',60)->assertJsonPath('data.1.percentage',30);
        $before=CampaignFundingPlan::orderBy('id')->get()->map->getAttributes()->all();
        $this->travel(1)->minutes();
        $this->putJson($base,['fundingPlan'=>$items])->assertOk();
        $this->assertSame($before,CampaignFundingPlan::orderBy('id')->get()->map->getAttributes()->all());
        $this->putJson($base,['fundingPlan'=>[[...$items[1],'sortOrder'=>0],[...$items[0],'description'=>null,'sortOrder'=>1]]])->assertOk()->assertJsonPath('data.0.id',$items[1]['id'])->assertJsonPath('data.1.description',null);
        $this->putJson($base,['fundingPlan'=>[]])->assertOk()->assertJsonPath('data',[]);$this->assertDatabaseCount('campaign_funding_plans',0);
    }

    public function test_invalid_amounts_totals_ids_and_missing_payload_leave_the_previous_plan_unchanged(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $item=$campaign->fundingPlan()->create(['category'=>'Original plan','amount'=>300,'percentage'=>30]);$before=$item->fresh()->getAttributes();
        $foreign=$this->campaign($this->user())->fundingPlan()->create(['category'=>'Other project','amount'=>10]);
        $this->login($owner);
        foreach([0,-1,0.001,10000000000000] as $amount)$this->putJson($base,['fundingPlan'=>[['category'=>'Invalid amount','amount'=>$amount]]])->assertUnprocessable();
        $invalidPlans = [
            [['category'=>'A','amount'=>600],['category'=>'B','amount'=>400.001]],
            [['id'=>$item->id,'category'=>'A','amount'=>100],['id'=>$item->id,'category'=>'B','amount'=>100]],
            [['id'=>$item->id,'category'=>'A','amount'=>100],['id'=>strtoupper($item->id),'category'=>'B','amount'=>100]],
            [['id'=>$foreign->id,'category'=>'Foreign','amount'=>100]],
        ];
        foreach($invalidPlans as $items)$this->putJson($base,['fundingPlan'=>$items])->assertUnprocessable();
        $this->putJson($base,[])->assertUnprocessable();
        $this->assertSame($before,$item->fresh()->getAttributes());$this->assertDatabaseCount('campaign_funding_plans',2);
    }

    public function test_reads_calculate_actual_percentages_without_overwriting_historical_data(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner,'published',10000);
        $item=$campaign->fundingPlan()->create(['category'=>'Real laboratory supplies','amount'=>100.50,'percentage'=>90]);$before=$item->fresh()->getAttributes();
        $this->login(null)->getJson('/api/v1/campaigns/'.$campaign->id.'/funding-plan')->assertOk()->assertJsonPath('data.0.percentage',1.01)->assertJsonPath('data.0.amount',100.5);
        $this->getJson('/api/v1/campaigns/public/'.$campaign->id)->assertOk()->assertJsonPath('data.fundingPlan.0.percentage',1.01);
        $this->login($owner)->getJson($this->path($campaign))->assertOk()->assertJsonPath('data.0.percentage',1.01);
        $this->assertSame($before,$item->fresh()->getAttributes());
    }

    public function test_reviewed_active_and_closed_campaigns_reject_all_budget_mutations(): void
    {
        $owner=$this->user();$this->login($owner);
        foreach(['pending_review','in_review','approved','published','funded','completed','failed','suspended','cancelled'] as $status){
            $campaign=$this->campaign($owner,$status);$item=$campaign->fundingPlan()->create(['category'=>'Fixed plan','amount'=>100]);$before=$item->fresh()->getAttributes();$base=$this->path($campaign);
            $this->putJson($base,['fundingPlan'=>[]])->assertUnprocessable();$this->postJson($base,['category'=>'Forbidden change','amount'=>10])->assertUnprocessable();$this->deleteJson($base.'/'.$item->id)->assertUnprocessable();
            $this->assertSame($before,$item->fresh()->getAttributes());
        }
        $campaign=$this->campaign($owner,'rejected');$this->putJson($this->path($campaign),['fundingPlan'=>[['category'=>'Revised plan','amount'=>100]]])->assertOk();
    }

    public function test_goal_changes_recalculate_percentages_without_silently_changing_planned_amounts(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$item=$campaign->fundingPlan()->create(['category'=>'Laboratory','amount'=>300,'percentage'=>30]);
        $base='/api/v1/entrepreneurs/me/campaigns/'.$campaign->id;
        $this->login($owner)->patchJson($base,['goalAmount'=>2000])->assertOk()->assertJsonPath('data.fundingPlan.0.id',$item->id)->assertJsonPath('data.fundingPlan.0.percentage',15);
        $this->patchJson($base,['goalAmount'=>250,'title'=>'Adjusted goal'])->assertOk()->assertJsonPath('data.fundingPlan.0.percentage',120);
        $this->assertSame(250.0,$campaign->fresh()->goal_amount);$this->assertSame('Adjusted goal',$campaign->fresh()->title);$this->assertSame(300.0,$item->fresh()->amount);
        $this->patchJson($base,['goalAmount'=>250,'fundingPlan'=>[['id'=>$item->id,'category'=>'Adjusted plan','amount'=>100]]])->assertOk()->assertJsonPath('data.fundingPlan.0.percentage',40);
    }

    public function test_campaign_creation_checks_its_plan_and_rolls_back_an_invalid_budget(): void
    {
        $owner=$this->user();$this->login($owner);$id=(string)Str::uuid();
        $body=['title'=>'Project with real budget','description'=>str_repeat('A real project description. ',3),'goalAmount'=>1000,'fundingPlan'=>[['id'=>$id,'category'=>'Equipment','amount'=>1000,'percentage'=>5]]];
        $this->postJson('/api/v1/entrepreneurs/me/campaigns',[...$body,'fundingPlan'=>[['category'=>'Invalid precision','amount'=>1000.001]]])->assertUnprocessable();
        $this->assertDatabaseCount('campaigns',0);$this->assertSame(0,$owner->entrepreneur->fresh()->total_campaigns);
        $this->postJson('/api/v1/entrepreneurs/me/campaigns',$body)->assertCreated()->assertJsonPath('data.fundingPlan.0.id',$id)->assertJsonPath('data.fundingPlan.0.percentage',100);
    }

    public function test_individual_add_remove_and_read_endpoints_keep_ownership_and_totals_consistent(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $id=$this->login($owner)->postJson($base,['category'=>'Equipment','amount'=>600,'percentage'=>2,'sortOrder'=>20])->assertCreated()->assertJsonPath('data.percentage',60)->json('data.id');
        $second=$this->postJson($base,['category'=>'Transport','amount'=>200])->assertCreated()->assertJsonPath('data.sortOrder',21)->json('data.id');
        $this->postJson($base,['category'=>'Invalid precision','amount'=>400.001])->assertUnprocessable();
        $this->login($this->user())->getJson($base)->assertForbidden();$this->putJson($base,['fundingPlan'=>[]])->assertForbidden();
        $this->login($this->user('admin'))->getJson('/api/v1/admin/campaigns/'.$campaign->id.'/funding-plan')->assertOk()->assertJsonPath('data.0.id',$id);
        $this->putJson($base,['fundingPlan'=>[]])->assertForbidden();
        $this->login(null)->getJson('/api/v1/campaigns/'.$campaign->id.'/funding-plan')->assertNotFound();
        $this->login($owner)->deleteJson($base.'/'.$id)->assertOk();$this->deleteJson($base.'/'.$second)->assertOk();$this->getJson($base)->assertOk()->assertJsonPath('data',[]);
    }

    public function test_an_insert_failure_rolls_back_all_replacements_including_updated_existing_rows(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $item=$campaign->fundingPlan()->create(['category'=>'Original','amount'=>300,'percentage'=>30]);$before=$item->fresh()->getAttributes();
        $armed=true;CampaignFundingPlan::saving(function($row)use(&$armed):void{if($armed&&$row->category==='Simulated failure')throw new \RuntimeException('Simulated write failure');});
        try {$this->login($owner)->putJson($base,['fundingPlan'=>[['id'=>$item->id,'category'=>'Changed','amount'=>200],['id'=>(string)Str::uuid(),'category'=>'Simulated failure','amount'=>100]]])->assertStatus(500);}finally{$armed=false;}
        $this->assertSame($before,$item->fresh()->getAttributes());$this->assertDatabaseCount('campaign_funding_plans',1);
    }

    public function test_locked_state_recheck_and_row_limit_do_not_discard_an_existing_plan(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);$this->login($owner);
        $items=array_map(fn($index)=>['category'=>'Part '.$index,'amount'=>1],range(1,30));
        $this->putJson($base,['fundingPlan'=>$items])->assertOk()->assertJsonCount(30,'data');
        $this->postJson($base,['category'=>'Extra part','amount'=>1])->assertUnprocessable();
        DB::table('campaigns')->where('id',$campaign->id)->update(['status'=>'approved']);
        try {app(FundingPlanBudget::class)->replace($campaign,[]);$this->fail('A stale draft must not bypass the locked state check.');}catch(\Symfony\Component\HttpKernel\Exception\HttpExceptionInterface $error){$this->assertSame(422,$error->getStatusCode());}
        $this->assertSame(30,$campaign->fundingPlan()->count());
    }

    public function test_budgets_above_the_goal_keep_actual_amounts_and_ratios_without_decimal_column_overflow(): void
    {
        $owner=$this->user();$campaign=$this->campaign($owner);$base=$this->path($campaign);
        $this->login($owner)->putJson($base,['fundingPlan'=>[['category'=>'Primary budget','amount'=>1000]]])->assertOk();
        $this->postJson($base,['category'=>'Additional reserve','amount'=>50])->assertCreated()->assertJsonPath('data.percentage',5);
        $this->getJson($base)->assertOk()->assertJsonCount(2,'data');
        $small=$this->campaign($owner,'draft',1);
        $saved=$this->putJson($this->path($small),['fundingPlan'=>[['category'=>'Full project budget','amount'=>10]]])->assertOk()->assertJsonPath('data.0.percentage',1000)->assertJsonPath('data.0.amount',10)->json('data');
        $this->putJson($this->path($small),['fundingPlan'=>$saved])->assertOk()->assertJsonPath('data.0.id',$saved[0]['id'])->assertJsonPath('data.0.percentage',1000);
        $this->assertNull($small->fundingPlan()->firstOrFail()->percentage);
        $this->getJson($this->path($small))->assertOk()->assertJsonPath('data.0.percentage',1000);
        $this->login($this->user('admin'))->getJson('/api/v1/admin/campaigns/'.$small->id.'/financial-audit')->assertOk()->assertJsonPath('data.fundingPlanComparison.0.budgetedPercentage',1000);
    }
}
