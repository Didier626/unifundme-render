<?php

use App\Models\CampaignWithdrawal;
use App\Services\FinancialMovementAudit;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('campaign_milestones', function (Blueprint $table) {
            $table->unsignedBigInteger('disbursement_cents')->nullable();
            $table->text('disbursement_evidence')->nullable();
            $table->unsignedInteger('disbursement_order')->nullable();
        });

        Schema::create('campaign_disbursement_requests', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('campaign_milestone_id')->unique()->constrained()->restrictOnDelete();
            $table->foreignUuid('expense_id')->nullable()->constrained('campaign_financial_movements')->restrictOnDelete();
            $table->foreignUuid('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('status', 20);
            $table->unsignedInteger('revision')->default(1);
            $table->text('evidence')->nullable();
            $table->text('review_notes')->nullable();
            $table->timestamps();
        });

        DB::transaction(function () {
            $audit = app(FinancialMovementAudit::class);
            foreach (CampaignWithdrawal::lazyById() as $withdrawal) {
                $audit->recordWithdrawal($withdrawal, $withdrawal->created_by);
            }
        });
    }

    public function down(): void
    {
        DB::transaction(function () {
            DB::table('campaign_financial_movement_history')
                ->whereIn('movement_id', DB::table('campaign_financial_movements')->where('source', 'withdrawal')->select('id'))
                ->delete();
            DB::table('campaign_financial_movements')->where('source', 'withdrawal')->delete();
        });
        Schema::dropIfExists('campaign_disbursement_requests');
        Schema::table('campaign_milestones', function (Blueprint $table) {
            $table->dropColumn(['disbursement_cents', 'disbursement_evidence', 'disbursement_order']);
        });
    }
};
