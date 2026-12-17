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
        Schema::create('environment_variables', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->uuid('environment_id');
            $table->string('key', 128);
            $table->text('value_ciphertext');
            $table->string('key_version', 64);
            $table->boolean('is_secret')->default(true);
            $table->boolean('enabled')->default(true);
            $table->bigInteger('lock_version')->default(1);
            $table->timestampsTz();
            $table->foreign(['workspace_id', 'environment_id'], 'environment_variables_environment_tenant_fk')
                ->references(['workspace_id', 'id'])->on('environments')->cascadeOnDelete();
            $table->unique(['environment_id', 'key']);
            $table->index(['workspace_id', 'environment_id']);
        });
        DB::statement("ALTER TABLE environment_variables ADD CONSTRAINT environment_variables_key_valid CHECK (key ~ '^[A-Za-z_][A-Za-z0-9_]*$')");
        DB::statement('ALTER TABLE environment_variables ADD CONSTRAINT environment_variables_ciphertext_present CHECK (length(value_ciphertext) > 0 AND length(key_version) > 0)');
        DB::statement('ALTER TABLE environment_variables ADD CONSTRAINT environment_variables_revision_positive CHECK (lock_version > 0)');
    }

    public function down(): void
    {
        Schema::dropIfExists('environment_variables');
    }
};
