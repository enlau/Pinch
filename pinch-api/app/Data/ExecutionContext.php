<?php

declare(strict_types=1);

namespace App\Data;

final readonly class ExecutionContext
{
    /**
     * @param  array<string, string>  $variables
     * @param  array<string, string>|null  $snapshotUploads  Base64 bytes captured at run submission.
     * @param  \Closure(): void|null  $beforeSend  Internal fencing checkpoint; never serialized into a job.
     */
    public function __construct(
        public string $workspaceId,
        public string $actorId,
        public ?string $environmentId = null,
        public array $variables = [],
        public bool $variablesResolved = false,
        public ?array $snapshotUploads = null,
        public string $capacityPool = 'interactive',
        public bool $retainResponse = false,
        public ?\Closure $beforeSend = null,
    ) {}
}
