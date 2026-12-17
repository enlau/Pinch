<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class StoreEnvironmentRequest extends ManagementRequest
{
    protected string $ability = 'manageEnvironments';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['name' => ['required', 'string', 'max:120']];
    }
}
