<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ai_usage_counters', function (Blueprint $table) {
            $table->string('key', 96)->primary();
            $table->date('day')->index();
            $table->unsignedInteger('requests')->default(0);
            $table->timestamp('updated_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_usage_counters');
    }
};
