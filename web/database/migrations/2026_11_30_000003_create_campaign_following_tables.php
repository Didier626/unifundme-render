<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('campaign_follows', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            // Keep preferences available for removal when a campaign is withdrawn or deleted.
            $table->uuid('campaign_id');
            $table->boolean('following')->default(false);
            $table->boolean('updates')->default(true);
            $table->boolean('closing_reminder')->default(true);
            $table->timestamps();
            $table->unique(['user_id', 'campaign_id']);
            $table->index(['campaign_id', 'following']);
        });
        Schema::create('campaign_notice_events', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            $table->uuid('campaign_id');
            // Survives deletion of bell notices and prevents replay of the same event.
            $table->string('event_key', 150);
            $table->timestamps();
            $table->unique(['user_id', 'event_key']);
        });
        Schema::table('activity_email_deliveries', function (Blueprint $table) {
            $table->json('delivery_context')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('activity_email_deliveries', fn (Blueprint $table) => $table->dropColumn('delivery_context'));
        Schema::dropIfExists('campaign_notice_events');
        Schema::dropIfExists('campaign_follows');
    }
};
