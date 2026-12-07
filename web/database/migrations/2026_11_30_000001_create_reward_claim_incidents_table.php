<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('reward_claim_incidents', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('reward_claim_id')->constrained('reward_claims')->cascadeOnDelete();
            $table->foreignUuid('reported_by')->constrained('users')->restrictOnDelete();
            $table->string('status', 20)->default('open');
            $table->string('previous_claim_status', 20);
            $table->text('description');
            $table->text('resolution')->nullable();
            $table->foreignUuid('resolved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();
            $table->index(['reward_claim_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('reward_claim_incidents');
    }
};
