<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class UpdateEnvironmentRequest extends ManagementRequest
{
    protected bool $conditional = true;

    protected string $ability = 'manageEnvironments';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['name' => ['sometimes', 'required', 'string', 'max:120']];
    }
}
