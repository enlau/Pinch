<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('workspaces', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('owner_id')->constrained('users')->restrictOnDelete();
            $table->string('name', 120);
            $table->string('slug', 120);
            $table->jsonb('settings')->default('{}');
            $table->bigInteger('lock_version')->default(1);
            $table->timestampsTz();
            $table->unique(['owner_id', 'slug']);
            $table->index(['owner_id', 'created_at', 'id']);
            $table->index(['created_at', 'id']);
        });
        DB::statement("ALTER TABLE workspaces ADD CONSTRAINT workspaces_settings_object CHECK (jsonb_typeof(settings) = 'object')");
        DB::statement('ALTER TABLE workspaces ADD CONSTRAINT workspaces_revision_positive CHECK (lock_version > 0)');
    }

    public function down(): void
    {
        Schema::dropIfExists('workspaces');
    }
};
