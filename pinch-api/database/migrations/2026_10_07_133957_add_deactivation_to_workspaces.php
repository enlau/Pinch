<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('workspaces', function (Blueprint $table): void {
            $table->timestampTz('deactivated_at')->nullable()->index();
        });
        Schema::table('environment_variables', function (Blueprint $table): void {
            $table->index(['workspace_id', 'environment_id', 'id'], 'variables_cursor_index');
        });
    }

    public function down(): void
    {
        Schema::table('environment_variables', fn (Blueprint $table) => $table->dropIndex('variables_cursor_index'));
        Schema::table('workspaces', fn (Blueprint $table) => $table->dropColumn('deactivated_at'));
    }
};
