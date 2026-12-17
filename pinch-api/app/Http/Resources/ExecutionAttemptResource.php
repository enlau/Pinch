<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\ExecutionAttempt;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin ExecutionAttempt */
final class ExecutionAttemptResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'attempt_number' => $this->attempt_number,
            'transport_outcome' => $this->transport_outcome,
            'assertion_outcome' => $this->assertion_outcome,
            'assertions' => $this->assertions,
            'upstream_status' => $this->upstream_status,
            'error_code' => $this->error_code,
            'diagnostics' => (object) $this->diagnostics,
            'bytes_received' => $this->bytes_received,
            'artifact_id' => $this->artifact_id,
            'queue_age_us' => $this->queue_age_us,
            'dns_resolution_us' => $this->dns_resolution_us,
            'tcp_us' => $this->tcp_us,
            'tls_us' => $this->tls_us,
            'ttfb_us' => $this->ttfb_us,
            'download_us' => $this->download_us,
            'transfer_total_us' => $this->transfer_total_us,
            'execution_wall_us' => $this->execution_wall_us,
            'started_at' => $this->started_at,
            'finished_at' => $this->finished_at,
        ];
    }
}
