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
        Schema::create('collection_runs', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('workspace_id')->constrained()->cascadeOnDelete();
            $table->uuid('collection_id')->nullable();
            $table->foreignUuid('requested_by')->constrained('users')->restrictOnDelete();
            $table->uuid('environment_id')->nullable();
            $table->string('state', 16)->default('queued');
            $table->string('execution_mode', 16);
            $table->smallInteger('concurrency');
            $table->boolean('stop_on_failure');
            $table->string('idempotency_key', 128);
            $table->char('input_hash', 64);
            $table->text('snapshot_ciphertext')->nullable();
            $table->string('key_version', 64)->nullable();
            $table->timestampTz('snapshot_expires_at', 6);
            $table->integer('total_count');
            $table->jsonb('counts')->default('{}');
            $table->timestampTz('started_at', 6)->nullable();
            $table->timestampTz('finished_at', 6)->nullable();
            $table->timestampTz('cancel_requested_at', 6)->nullable();
            $table->timestampTz('deadline_at', 6);
            $table->timestampTz('expires_at', 6)->index();
            $table->timestampsTz(6);
            $table->unique(['workspace_id', 'id']);
            $table->unique(['workspace_id', 'requested_by', 'idempotency_key'], 'runs_idempotency_unique');
            $table->index(['workspace_id', 'created_at', 'id']);
            $table->index(['state', 'updated_at']);
        });
        DB::statement('ALTER TABLE collection_runs ALTER COLUMN snapshot_ciphertext SET STORAGE EXTERNAL');
        DB::statement('ALTER TABLE collection_runs ADD CONSTRAINT runs_collection_tenant_fk FOREIGN KEY (workspace_id, collection_id) REFERENCES collections(workspace_id, id) ON DELETE SET NULL (collection_id)');
        DB::statement('ALTER TABLE collection_runs ADD CONSTRAINT runs_environment_tenant_fk FOREIGN KEY (workspace_id, environment_id) REFERENCES environments(workspace_id, id) ON DELETE SET NULL (environment_id)');
        DB::statement("ALTER TABLE collection_runs ADD CONSTRAINT runs_valid CHECK (state IN ('queued','running','completed','failed','cancelled') AND execution_mode IN ('sequential','parallel') AND concurrency BETWEEN 1 AND 4 AND (execution_mode != 'sequential' OR concurrency = 1) AND total_count BETWEEN 1 AND 1000 AND jsonb_typeof(counts) = 'object' AND ((snapshot_ciphertext IS NULL) = (key_version IS NULL)))");
        Schema::create('collection_run_items', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('workspace_id');
            $table->uuid('run_id');
            $table->uuid('source_request_id');
            $table->bigInteger('source_revision');
            $table->integer('sequence');
            $table->integer('iteration');
            $table->string('state', 16)->default('queued');
            $table->text('definition_ciphertext')->nullable();
            $table->string('key_version', 64)->nullable();
            $table->uuid('lease_token')->nullable();
            $table->bigInteger('fence')->default(0);
            $table->timestampTz('lease_expires_at', 6)->nullable();
            $table->timestampTz('send_started_at', 6)->nullable();
            $table->timestampTz('dispatched_at', 6)->nullable();
            $table->integer('dispatch_generation')->default(0);
            $table->integer('attempt_count')->default(0);
            $table->timestampsTz(6);
            $table->foreign(['workspace_id', 'run_id'])->references(['workspace_id', 'id'])->on('collection_runs')->cascadeOnDelete();
            $table->unique(['workspace_id', 'id']);
            $table->unique(['workspace_id', 'run_id', 'id'], 'run_items_tenant_identity');
            $table->unique(['run_id', 'iteration', 'sequence']);
            $table->index(['run_id', 'state', 'iteration', 'sequence']);
        });
        DB::statement('ALTER TABLE collection_run_items ALTER COLUMN definition_ciphertext SET STORAGE EXTERNAL');
        DB::statement("ALTER TABLE collection_run_items ADD CONSTRAINT run_items_valid CHECK (state IN ('queued','running','completed','failed','cancelled','skipped','unknown') AND fence >= 0 AND attempt_count >= 0 AND sequence >= 0 AND iteration >= 0 AND dispatch_generation >= 0 AND source_revision > 0 AND ((state = 'running') = (lease_token IS NOT NULL)) AND ((lease_token IS NULL) = (lease_expires_at IS NULL)) AND ((definition_ciphertext IS NULL) = (key_version IS NULL)))");
        Schema::create('execution_attempts', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('workspace_id');
            $table->uuid('run_id');
            $table->uuid('run_item_id');
            $table->integer('attempt_number');
            $table->bigInteger('fence');
            $table->string('transport_outcome', 32)->default('prepared');
            $table->string('assertion_outcome', 16)->default('not_evaluated');
            $table->smallInteger('upstream_status')->nullable();
            $table->string('error_code', 64)->nullable();
            $table->jsonb('diagnostics')->default('{}');
            $table->jsonb('assertions')->default('[]');
            $table->bigInteger('dns_resolution_us')->nullable();
            $table->bigInteger('tcp_us')->nullable();
            $table->bigInteger('tls_us')->nullable();
            $table->bigInteger('ttfb_us')->nullable();
            $table->bigInteger('download_us')->nullable();
            $table->bigInteger('transfer_total_us')->nullable();
            $table->bigInteger('execution_wall_us')->nullable();
            $table->bigInteger('queue_age_us')->nullable();
            $table->bigInteger('bytes_received')->default(0);
            $table->uuid('artifact_id')->nullable();
            $table->timestampTz('started_at', 6);
            $table->timestampTz('finished_at', 6)->nullable();
            $table->timestampsTz(6);
            $table->foreign(['workspace_id', 'run_id', 'run_item_id'], 'attempts_item_tenant_fk')->references(['workspace_id', 'run_id', 'id'])->on('collection_run_items')->cascadeOnDelete();
            $table->unique(['run_item_id', 'attempt_number']);
            $table->unique(['workspace_id', 'id']);
        });
        DB::statement('ALTER TABLE execution_attempts ADD CONSTRAINT attempts_artifact_tenant_fk FOREIGN KEY (workspace_id, artifact_id) REFERENCES execution_artifacts(workspace_id, id) ON DELETE SET NULL (artifact_id)');
        DB::statement("ALTER TABLE execution_attempts ADD CONSTRAINT attempts_valid CHECK (attempt_number > 0 AND fence > 0 AND transport_outcome IN ('prepared','sending','response_received','failed','unknown') AND assertion_outcome IN ('not_evaluated','passed','failed') AND bytes_received >= 0 AND jsonb_typeof(diagnostics) = 'object' AND jsonb_typeof(assertions) = 'array' AND octet_length(diagnostics::text) <= 65536 AND (upstream_status IS NULL OR upstream_status BETWEEN 100 AND 599) AND (dns_resolution_us IS NULL OR dns_resolution_us >= 0) AND (tcp_us IS NULL OR tcp_us >= 0) AND (tls_us IS NULL OR tls_us >= 0) AND (ttfb_us IS NULL OR ttfb_us >= 0) AND (download_us IS NULL OR download_us >= 0) AND (transfer_total_us IS NULL OR transfer_total_us >= 0) AND (execution_wall_us IS NULL OR execution_wall_us >= 0) AND (queue_age_us IS NULL OR queue_age_us >= 0))");
        Schema::create('outbox_messages', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('workspace_id');
            $table->uuid('run_id');
            $table->uuid('item_id')->nullable();
            $table->string('event_type', 32);
            $table->string('event_key')->unique();
            $table->timestampTz('available_at', 6);
            $table->timestampTz('published_at', 6)->nullable();
            $table->integer('publish_attempts')->default(0);
            $table->timestampsTz(6);
            $table->foreign(['workspace_id', 'run_id'])->references(['workspace_id', 'id'])->on('collection_runs')->cascadeOnDelete();
            $table->foreign(['workspace_id', 'run_id', 'item_id'], 'outbox_item_tenant_fk')->references(['workspace_id', 'run_id', 'id'])->on('collection_run_items')->cascadeOnDelete();
        });
        DB::statement('CREATE INDEX outbox_pending_index ON outbox_messages (available_at, id) WHERE published_at IS NULL');
        DB::statement("ALTER TABLE outbox_messages ADD CONSTRAINT outbox_type_valid CHECK ((event_type = 'schedule_run' AND item_id IS NULL) OR (event_type = 'execute_item' AND item_id IS NOT NULL))");
    }

    public function down(): void
    {
        foreach (['outbox_messages', 'execution_attempts', 'collection_run_items', 'collection_runs'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
