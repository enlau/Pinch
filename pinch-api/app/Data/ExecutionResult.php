<?php

declare(strict_types=1);

namespace App\Data;

final readonly class ExecutionResult
{
    /** @param array<string, mixed>|null $upstream @param array<string, mixed> $diagnostics */
    public function __construct(
        public string $executionId,
        public string $outcome,
        public ?array $upstream,
        public array $diagnostics,
        public ?string $errorCode = null,
    ) {}
}
