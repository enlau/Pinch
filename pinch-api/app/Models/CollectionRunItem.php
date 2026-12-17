<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\CollectionRunItemFactory;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Hidden(['definition_ciphertext', 'key_version', 'lease_token'])]
final class CollectionRunItem extends Model
{
    /** @use HasFactory<CollectionRunItemFactory> */
    use HasFactory, HasUuids;

    protected $dateFormat = 'Y-m-d H:i:s.u';

    /** @return list<string> */
    public static function coordinationColumns(): array
    {
        return ['id', 'workspace_id', 'run_id', 'state', 'sequence', 'iteration', 'fence', 'attempt_count', 'dispatch_generation', 'lease_token', 'lease_expires_at', 'send_started_at', 'dispatched_at', 'created_at', 'updated_at'];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'source_revision' => 'integer',
            'sequence' => 'integer',
            'iteration' => 'integer',
            'fence' => 'integer',
            'attempt_count' => 'integer',
            'dispatch_generation' => 'integer',
            'lease_expires_at' => 'immutable_datetime',
            'send_started_at' => 'immutable_datetime',
            'dispatched_at' => 'immutable_datetime',
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
        ];
    }

    /** @return BelongsTo<CollectionRun, $this> */
    public function run(): BelongsTo
    {
        return $this->belongsTo(CollectionRun::class, 'run_id');
    }

    /** @return HasMany<ExecutionAttempt, $this> */
    public function attempts(): HasMany
    {
        return $this->hasMany(ExecutionAttempt::class, 'run_item_id');
    }
}
