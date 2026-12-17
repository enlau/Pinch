<?php

declare(strict_types=1);

namespace App\Data;

final readonly class SecretContext
{
    public function __construct(
        public string $workspaceId,
        public string $environmentId,
        public string $variableId,
    ) {}

    public function authenticatedData(string $keyVersion): string
    {
        return json_encode(['pinch-vault-v1', $keyVersion, $this->workspaceId, $this->environmentId, $this->variableId], JSON_THROW_ON_ERROR);
    }
}
