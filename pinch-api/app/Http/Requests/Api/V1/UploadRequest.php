<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;

final class UploadRequest extends FormRequest
{
    public function authorize(): bool
    {
        Gate::authorize('upload', $this->route('workspace'));

        return true;
    }

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['file' => ['required', 'file', 'max:10240']];
    }
}
