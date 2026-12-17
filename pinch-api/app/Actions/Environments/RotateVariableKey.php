<?php

declare(strict_types=1);

namespace App\Actions\Environments;

use App\Actions\Workspaces\PersistRevision;
use App\Contracts\SecretCipher;
use App\Data\EncryptedSecret;
use App\Models\EnvironmentVariable;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

final class RotateVariableKey
{
    public function __construct(private readonly SecretCipher $cipher, private readonly PersistRevision $revisions) {}

    public function handle(string $workspaceId, string $variableId): void
    {
        DB::transaction(function () use ($workspaceId, $variableId): void {
            $workspace = Workspace::query()->whereNull('deactivated_at')->lockForUpdate()->find($workspaceId);
            if ($workspace === null) {
                return;
            }
            $variable = EnvironmentVariable::query()->where('workspace_id', $workspaceId)->lockForUpdate()->find($variableId);
            if ($variable === null || $variable->key_version === config('vault.active_key_version')) {
                return;
            }
            $plaintext = $this->cipher->decrypt(new EncryptedSecret($variable->value_ciphertext, $variable->key_version), $variable->secretContext());
            try {
                $variable->setEncryptedValue($this->cipher->encrypt($plaintext, $variable->secretContext()));
                $this->revisions->handle($variable, $variable->lock_version);
            } finally {
                sodium_memzero($plaintext);
            }
        }, 3);
    }
}
