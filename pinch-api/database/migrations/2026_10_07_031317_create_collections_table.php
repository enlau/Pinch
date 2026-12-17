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
        Schema::create('collections', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 160);
            $table->text('description')->nullable();
            $table->bigInteger('position')->default(1024);
            $table->bigInteger('lock_version')->default(1);
            $table->timestampsTz();
            $table->unique(['workspace_id', 'id']);
            $table->index(['workspace_id', 'position', 'id']);
        });
        DB::statement('ALTER TABLE collections ADD CONSTRAINT collections_revision_position_valid CHECK (lock_version > 0 AND position >= 0)');
    }

    public function down(): void
    {
        Schema::dropIfExists('collections');
    }
};
