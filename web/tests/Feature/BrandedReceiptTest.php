<?php

namespace Tests\Feature;

use App\Models\Campaign;
use App\Models\Category;
use App\Models\Investment;
use App\Models\InvestorProfile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Tests\TestCase;

class BrandedReceiptTest extends TestCase
{
    use RefreshDatabase;

    private function receipt(): Investment
    {
        $this->seed();
        $owner = User::create(['email' => 'owner@example.test', 'password_hash' => 'unused', 'email_verified' => true]);
        $donor = User::create(['email' => 'donor@example.test', 'password_hash' => 'unused', 'email_verified' => true]);
        $donor->assignRole('investor');
        InvestorProfile::create(['user_id' => $donor->id, 'first_name' => 'Ana', 'last_name' => 'Pérez', 'max_investment' => 1000]);
        $campaign = Campaign::create(['creator_id' => $owner->id, 'category_id' => Category::first()->id, 'title' => 'Rescate animal <prueba>', 'slug' => 'receipt-test', 'description' => 'Descripción de prueba.', 'goal_amount' => 1000, 'current_amount' => 100, 'status' => 'published']);

        return Investment::create(['investor_id' => $donor->id, 'campaign_id' => $campaign->id, 'amount' => 100.50, 'currency' => 'BOB', 'status' => 'completed']);
    }

    public function test_download_embeds_the_logo_and_remains_private(): void
    {
        $investment = $this->receipt();
        $path = '/api/v1/investments/'.$investment->id.'/receipt';
        $this->getJson($path)->assertUnauthorized();
        $this->withToken($investment->investor->createToken('receipt')->plainTextToken)
            ->get($path)->assertOk()->assertHeader('Content-Type', 'application/pdf')
            ->assertDownload('recibo_inversion_'.$investment->id.'.pdf');
        $content = $this->get($path)->getContent();
        $this->assertStringStartsWith('%PDF-', $content);
        $this->assertMatchesRegularExpression('~/Subtype\s*/Image~', $content);
        $other = User::create(['email' => 'other@example.test', 'password_hash' => 'unused', 'email_verified' => true]);
        $other->assignRole('investor');
        Auth::forgetGuards();
        $this->withToken($other->createToken('other')->plainTextToken)->getJson($path)->assertNotFound();
    }

    public function test_template_uses_the_versioned_png_and_escapes_campaign_data(): void
    {
        $investment = $this->receipt()->load(['campaign', 'reward', 'investor.investor']);
        $logo = 'data:image/png;base64,'.base64_encode(file_get_contents(public_path('logo-color.png')));
        $html = view('pdf.receipt', ['investment' => $investment, 'brandLogo' => $logo])->render();
        $this->assertStringContainsString('src="'.$logo.'"', $html);
        $this->assertStringContainsString('alt="UniFundMe"', $html);
        $this->assertStringContainsString('Operación con saldo simulado.', $html);
        $this->assertStringContainsString('No se realizó un cobro bancario.', $html);
        $this->assertStringContainsString('Rescate animal &lt;prueba&gt;', $html);
        $this->assertStringContainsString('Registrado', $html);
        $this->assertStringContainsString('Bs 100,50', $html);
        $this->assertStringContainsString('Sin recompensa', $html);
        $this->assertStringNotContainsString('src="https:', $html);
    }
}
