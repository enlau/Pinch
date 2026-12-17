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
        Schema::create('workspace_members', function (Blueprint $table): void {
            $table->foreignUuid('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('role', 16);
            $table->timestampsTz();
            $table->primary(['workspace_id', 'user_id']);
            $table->index(['user_id', 'workspace_id']);
        });
        DB::statement("ALTER TABLE workspace_members ADD CONSTRAINT workspace_members_role_valid CHECK (role IN ('owner', 'admin', 'editor', 'viewer'))");
        DB::statement("CREATE UNIQUE INDEX workspace_members_one_owner ON workspace_members (workspace_id) WHERE role = 'owner'");
    }

    public function down(): void
    {
        Schema::dropIfExists('workspace_members');
    }
};
