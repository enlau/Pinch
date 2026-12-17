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
        Schema::create('uploads', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('object_key')->unique();
            $table->string('content_type', 255);
            $table->bigInteger('size_bytes');
            $table->char('sha256', 64);
            $table->timestampTz('expires_at');
            $table->timestampsTz();
            $table->unique(['workspace_id', 'id']);
            $table->index('expires_at');
        });
        DB::statement("ALTER TABLE uploads ADD CONSTRAINT uploads_metadata_valid CHECK (size_bytes >= 0 AND sha256 ~ '^[0-9a-f]{64}$')");
    }

    public function down(): void
    {
        Schema::dropIfExists('uploads');
    }
};
