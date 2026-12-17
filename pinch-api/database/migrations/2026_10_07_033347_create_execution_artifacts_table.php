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
        Schema::create('execution_artifacts', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('workspace_id')->constrained()->cascadeOnDelete();
            $table->string('object_key')->unique();
            $table->bigInteger('size_bytes');
            $table->timestampTz('expires_at')->index();
            $table->timestampsTz();
            $table->unique(['workspace_id', 'id']);
        });
        DB::statement('ALTER TABLE execution_artifacts ADD CONSTRAINT execution_artifacts_size_valid CHECK (size_bytes >= 0 AND size_bytes <= 10485760)');
    }

    public function down(): void
    {
        Schema::dropIfExists('execution_artifacts');
    }
};
