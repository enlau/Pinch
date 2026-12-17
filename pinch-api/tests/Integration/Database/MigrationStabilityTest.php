<?php

declare(strict_types=1);

use Illuminate\Foundation\Testing\RefreshDatabaseState;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

it('migrates rolls back and rebuilds the complete PostgreSQL schema', function (): void {
    try {
        $this->artisan('migrate:fresh', ['--force' => true])->assertSuccessful();
        $this->artisan('migrate:reset', ['--force' => true])->assertSuccessful();
        expect(Schema::hasTable('users'))->toBeFalse()->and(Schema::hasTable('workspaces'))->toBeFalse();
        $this->artisan('migrate', ['--force' => true])->assertSuccessful();

        $uuidColumns = DB::select("SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('users', 'workspaces', 'collections', 'saved_requests', 'environments', 'environment_variables', 'uploads', 'collection_runs', 'collection_run_items', 'execution_attempts', 'outbox_messages') AND column_name = 'id'");
        expect($uuidColumns)->toHaveCount(11);
        foreach ($uuidColumns as $column) {
            expect($column->data_type)->toBe('uuid');
        }
        expect(Schema::hasTable('workspace_members'))->toBeTrue();
        $defaultIndex = DB::selectOne("SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'environments_one_default_per_workspace'");
        expect($defaultIndex->indexdef)->toContain('UNIQUE INDEX')->toContain('WHERE is_default');
    } finally {
        RefreshDatabaseState::$migrated = false;
    }
})->group('migrations');
