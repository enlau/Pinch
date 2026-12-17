<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class CancelCollectionRunRequest extends ManagementRequest
{
    protected string $ability = 'cancelRun';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [];
    }
}
