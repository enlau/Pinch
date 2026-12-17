<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\CollectionRunFactory;
use Illuminate\Contracts\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Hidden(['snapshot_ciphertext', 'key_version', 'input_hash', 'idempotency_key'])]
final class CollectionRun extends Model
{
    /** @use HasFactory<CollectionRunFactory> */
    use HasFactory, HasUuids;

    protected $dateFormat = 'Y-m-d H:i:s.u';

    /** @return list<string> */
    public static function metadataColumns(): array
    {
        return ['id', 'workspace_id', 'collection_id', 'environment_id', 'requested_by', 'state', 'execution_mode', 'concurrency', 'stop_on_failure', 'total_count', 'counts', 'created_at', 'updated_at', 'started_at', 'finished_at', 'cancel_requested_at', 'deadline_at', 'expires_at'];
    }

    public function resolveRouteBindingQuery(mixed $query, mixed $value, mixed $field = null): Builder
    {
        return parent::resolveRouteBindingQuery($query, $value, $field)->select(self::metadataColumns());
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'concurrency' => 'integer',
            'stop_on_failure' => 'boolean',
            'total_count' => 'integer',
            'counts' => 'array',
            'snapshot_expires_at' => 'immutable_datetime',
            'deadline_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
            'started_at' => 'immutable_datetime',
            'finished_at' => 'immutable_datetime',
            'cancel_requested_at' => 'immutable_datetime',
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
        ];
    }

    /** @return HasMany<CollectionRunItem, $this> */
    public function items(): HasMany
    {
        return $this->hasMany(CollectionRunItem::class, 'run_id');
    }

    /** @return BelongsTo<Workspace, $this> */
    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class, 'workspace_id');
    }
}
