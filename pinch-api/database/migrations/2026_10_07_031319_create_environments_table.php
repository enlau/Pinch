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
        Schema::create('environments', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 120);
            $table->boolean('is_default')->default(false);
            $table->bigInteger('lock_version')->default(1);
            $table->timestampsTz();
            $table->unique(['workspace_id', 'id']);
            $table->unique(['workspace_id', 'name']);
        });
        DB::statement('CREATE UNIQUE INDEX environments_one_default_per_workspace ON environments (workspace_id) WHERE is_default');
        DB::statement('ALTER TABLE environments ADD CONSTRAINT environments_revision_positive CHECK (lock_version > 0)');
    }

    public function down(): void
    {
        Schema::dropIfExists('environments');
    }
};
