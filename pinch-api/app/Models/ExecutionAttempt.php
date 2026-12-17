<?php

declare(strict_types=1);

namespace App\Models;

use Database\Factories\ExecutionAttemptFactory;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

final class ExecutionAttempt extends Model
{
    /** @use HasFactory<ExecutionAttemptFactory> */
    use HasFactory, HasUuids;

    protected $dateFormat = 'Y-m-d H:i:s.u';

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'attempt_number' => 'integer',
            'fence' => 'integer',
            'diagnostics' => 'array',
            'assertions' => 'array',
            'upstream_status' => 'integer',
            'bytes_received' => 'integer',
            'started_at' => 'immutable_datetime',
            'finished_at' => 'immutable_datetime',
            'dns_resolution_us' => 'integer',
            'tcp_us' => 'integer',
            'tls_us' => 'integer',
            'ttfb_us' => 'integer',
            'download_us' => 'integer',
            'transfer_total_us' => 'integer',
            'execution_wall_us' => 'integer',
            'queue_age_us' => 'integer',
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
        ];
    }

    /** @return BelongsTo<CollectionRunItem, $this> */
    public function item(): BelongsTo
    {
        return $this->belongsTo(CollectionRunItem::class, 'run_item_id');
    }
}
