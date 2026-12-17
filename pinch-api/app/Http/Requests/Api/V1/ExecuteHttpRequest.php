<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Validator;

final class ExecuteHttpRequest extends FormRequest
{
    public function authorize(): bool
    {
        Gate::authorize('execute', $this->route('workspace'));

        return true;
    }

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [
            'request' => ['required_without:saved_request_id', 'prohibits:saved_request_id', 'array'],
            'saved_request_id' => ['required_without:request', 'prohibits:request', 'uuid'],
            'environment_id' => ['sometimes', 'nullable', 'uuid'],
            'variables' => ['sometimes', 'array', 'max:1000'],
            'variables.*' => ['present', 'string', 'max:65536'],
        ];
    }

    /** @return list<\Closure> */
    public function after(): array
    {
        return [function (Validator $validator): void {
            if (array_diff(array_keys($this->all()), ['request', 'saved_request_id', 'environment_id', 'variables'])) {
                $validator->errors()->add('request', 'Unknown execution fields.');
            }
            foreach (array_keys(is_array($this->input('variables')) ? $this->input('variables') : []) as $key) {
                if (! preg_match('/\A[A-Za-z_][A-Za-z0-9_]*\z/', (string) $key)) {
                    $validator->errors()->add('variables', 'Invalid variable name.');
                }
            }
        }];
    }
}
