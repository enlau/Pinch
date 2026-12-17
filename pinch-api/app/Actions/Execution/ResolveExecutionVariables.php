<?php

declare(strict_types=1);

namespace App\Actions\Execution;

use App\Contracts\SecretCipher;
use App\Data\EncryptedSecret;
use App\Data\ExecutionContext;
use App\Models\Environment;
use App\Models\EnvironmentVariable;
use Illuminate\Validation\ValidationException;

final class ResolveExecutionVariables
{
    public function __construct(private readonly SecretCipher $cipher) {}

    /** @return array<string, string> */
    public function handle(ExecutionContext $context): array
    {
        $default = Environment::query()->where('workspace_id', $context->workspaceId)->where('is_default', true)->firstOrFail();
        $ids = [$default->id];
        if ($context->environmentId !== null) {
            $selected = Environment::query()->where('workspace_id', $context->workspaceId)->findOrFail($context->environmentId);
            $ids[] = $selected->id;
        }
        $values = [];
        $bytes = 0;
        foreach (array_unique($ids) as $id) {
            $rows = EnvironmentVariable::query()->where('workspace_id', $context->workspaceId)->where('environment_id', $id)->where('enabled', true)->limit(1001)->get();
            if ($rows->count() > 1000) {
                throw ValidationException::withMessages(['environment_id' => 'The environment contains too many variables.']);
            }
            foreach ($rows as $row) {
                $value = $this->cipher->decrypt(new EncryptedSecret($row->value_ciphertext, $row->key_version), $row->secretContext());
                $bytes += strlen($value);
                if ($bytes > config('execution.max_body_bytes')) {
                    throw ValidationException::withMessages(['variables' => 'Variables exceed the size limit.']);
                }
                $values[$row->key] = $value;
            }
        }
        $values = array_replace($values, $context->variables);
        if (array_sum(array_map(strlen(...), $values)) > config('execution.max_body_bytes')) {
            throw ValidationException::withMessages(['variables' => 'Variables exceed the size limit.']);
        }

        return $values;
    }
}
