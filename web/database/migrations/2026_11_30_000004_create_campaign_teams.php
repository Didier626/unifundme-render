<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('campaign_team_invitations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('campaign_id')->constrained('campaigns')->cascadeOnDelete();
            $table->foreignUuid('recipient_id')->constrained('users')->cascadeOnDelete();
            $table->foreignUuid('invited_by')->constrained('users')->restrictOnDelete();
            $table->uuid('request_id')->unique();
            $table->string('status', 20)->default('pending');
            $table->timestamp('expires_at');
            $table->timestamp('responded_at')->nullable();
            $table->timestamps();
            $table->index(['campaign_id', 'recipient_id', 'status']);
            $table->index(['recipient_id', 'created_at']);
        });
        Schema::create('campaign_team_members', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('campaign_id')->constrained('campaigns')->cascadeOnDelete();
            $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignUuid('invitation_id')->nullable()->constrained('campaign_team_invitations')->nullOnDelete();
            $table->timestamp('joined_at');
            $table->timestamp('removed_at')->nullable();
            $table->timestamps();
            $table->unique(['campaign_id', 'user_id']);
        });
        Schema::create('campaign_team_events', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('campaign_id')->constrained('campaigns')->cascadeOnDelete();
            $table->foreignUuid('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('recipient_id')->nullable()->constrained('users')->nullOnDelete();
            $table->uuid('invitation_id')->nullable();
            $table->string('action', 30);
            $table->timestamps();
            $table->index(['campaign_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('campaign_team_events');
        Schema::dropIfExists('campaign_team_members');
        Schema::dropIfExists('campaign_team_invitations');
    }
};
