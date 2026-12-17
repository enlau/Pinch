<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Actions\Environments\RotateVariableKey;
use App\Models\EnvironmentVariable;
use Illuminate\Console\Command;

final class RotateVaultKeys extends Command
{
    protected $signature = 'vault:rotate {--workspace= : Restrict to one workspace UUID}';

    protected $description = 'Re-encrypt variables under the active configured vault key without printing values.';

    public function handle(RotateVariableKey $rotate): int
    {
        $query = EnvironmentVariable::query()->where('key_version', '!=', config('vault.active_key_version'))->select(['id', 'workspace_id']);
        if ($this->option('workspace') !== null) {
            $query->where('workspace_id', $this->option('workspace'));
        }
        foreach ($query->lazyById(100) as $variable) {
            $rotate->handle($variable->workspace_id, $variable->id);
        }

        return self::SUCCESS;
    }
}
