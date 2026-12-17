<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Data\ExecutionResult;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin ExecutionResult */
final class ExecutionResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'execution_id' => $this->executionId, 'outcome' => $this->outcome, 'upstream' => $this->upstream,
            ...$this->diagnostics,
            'error' => $this->errorCode === null ? null : ['code' => $this->errorCode],
        ];
    }

    public function withResponse(Request $request, JsonResponse $response): void
    {
        $response->headers->set('Cache-Control', 'private, no-store');
    }

    /** @return array<string, mixed> */
    public function with(Request $request): array
    {
        return ['meta' => ['trace_id' => $this->executionId]];
    }
}
