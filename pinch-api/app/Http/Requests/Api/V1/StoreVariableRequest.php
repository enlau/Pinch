<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class StoreVariableRequest extends ManagementRequest
{
    protected string $ability = 'manageEnvironments';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['key' => ['required', 'string', 'max:128', 'regex:/\A[A-Za-z_][A-Za-z0-9_]*\z/'], 'value' => ['present', 'string', 'max:65536'], 'is_secret' => ['sometimes', 'boolean'], 'enabled' => ['sometimes', 'boolean']];
    }
}
