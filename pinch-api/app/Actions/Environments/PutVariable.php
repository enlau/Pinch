<?php

declare(strict_types=1);

namespace App\Actions\Environments;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Contracts\SecretCipher;
use App\Models\Environment;
use App\Models\EnvironmentVariable;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Str;

final class PutVariable
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions, private readonly SecretCipher $cipher) {}

    /** @param array<string, mixed> $data */
    public function handle(Workspace $workspace, User $actor, Environment $environment, #[\SensitiveParameter] array $data, ?EnvironmentVariable $existing = null, ?int $revision = null): EnvironmentVariable
    {
        return $this->scope->handle($workspace, $actor, 'manageEnvironments', function (Workspace $locked) use ($environment, $data, $existing, $revision): EnvironmentVariable {
            $parent = $locked->environments()->findOrFail($environment->id);
            $variable = $existing === null ? new EnvironmentVariable : $parent->variables()->where('workspace_id', $locked->id)->lockForUpdate()->findOrFail($existing->id);
            if ($existing === null) {
                $variable->id = (string) Str::uuid7();
                $variable->workspace_id = $locked->id;
                $variable->environment_id = $parent->id;
            } else {
                $this->revisions->check($variable, $revision);
            }
            $variable->fill(array_intersect_key($data, array_flip(['key', 'enabled', 'is_secret'])));
            if (array_key_exists('value', $data)) {
                $variable->setEncryptedValue($this->cipher->encrypt($data['value'], $variable->secretContext()));
            }
            if ($existing === null) {
                $variable->save();
            } else {
                $this->revisions->handle($variable, $revision);
            }

            return $variable->refresh();
        });
    }
}
