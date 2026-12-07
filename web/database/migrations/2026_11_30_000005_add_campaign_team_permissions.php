<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('campaign_team_members', function (Blueprint $table) {
            $table->json('permissions')->nullable();
            $table->unsignedInteger('permissions_version')->default(0);
        });
        Schema::table('campaign_team_events', function (Blueprint $table) {
            $table->string('entity_type', 40)->nullable();
            $table->uuid('entity_id')->nullable();
            $table->json('details')->nullable();
        });
        Schema::table('campaign_updates', function (Blueprint $table) {
            $table->string('request_fingerprint', 64)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('campaign_updates', fn (Blueprint $table) => $table->dropColumn('request_fingerprint'));
        Schema::table('campaign_team_events', fn (Blueprint $table) => $table->dropColumn(['entity_type', 'entity_id', 'details']));
        Schema::table('campaign_team_members', fn (Blueprint $table) => $table->dropColumn(['permissions', 'permissions_version']));
    }
};
