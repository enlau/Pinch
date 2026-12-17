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
        Schema::create('saved_requests', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->uuid('collection_id');
            $table->string('name', 160);
            $table->string('method', 16);
            $table->text('url_template');
            $table->jsonb('query_params')->default('[]');
            $table->jsonb('headers')->default('[]');
            $table->jsonb('body')->default('{"mode":"none"}');
            $table->jsonb('auth')->default('{"type":"none"}');
            $table->jsonb('options')->default('{}');
            $table->jsonb('assertions')->default('[]');
            $table->smallInteger('definition_version')->default(1);
            $table->bigInteger('position')->default(1024);
            $table->bigInteger('lock_version')->default(1);
            $table->timestampsTz();
            $table->unique(['workspace_id', 'id']);
            $table->foreign(['workspace_id', 'collection_id'], 'saved_requests_collection_tenant_fk')
                ->references(['workspace_id', 'id'])->on('collections')->cascadeOnDelete();
            $table->index(['workspace_id', 'collection_id', 'position', 'id'], 'saved_requests_collection_order_index');
        });
        DB::statement("ALTER TABLE saved_requests ADD CONSTRAINT saved_requests_method_valid CHECK (method IN ('GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'))");
        DB::statement("ALTER TABLE saved_requests ADD CONSTRAINT saved_requests_arrays_valid CHECK (jsonb_typeof(query_params) = 'array' AND jsonb_typeof(headers) = 'array' AND jsonb_typeof(assertions) = 'array')");
        DB::statement("ALTER TABLE saved_requests ADD CONSTRAINT saved_requests_objects_valid CHECK (jsonb_typeof(body) = 'object' AND jsonb_typeof(auth) = 'object' AND jsonb_typeof(options) = 'object')");
        DB::statement("ALTER TABLE saved_requests ADD CONSTRAINT saved_requests_body_mode_valid CHECK (jsonb_exists(body, 'mode') AND body->>'mode' IS NOT NULL AND body->>'mode' IN ('none', 'json', 'raw', 'urlencoded', 'multipart', 'binary'))");
        DB::statement('ALTER TABLE saved_requests ADD CONSTRAINT saved_requests_versions_valid CHECK (definition_version = 1 AND lock_version > 0 AND position >= 0)');
    }

    public function down(): void
    {
        Schema::dropIfExists('saved_requests');
    }
};
