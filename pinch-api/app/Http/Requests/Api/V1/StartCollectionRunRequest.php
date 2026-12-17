<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Validation\Validator;

final class StartCollectionRunRequest extends ManagementRequest
{
    protected string $ability = 'startRun';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [
            'environment_id' => ['sometimes', 'nullable', 'uuid'],
            'variables' => ['sometimes', 'array', 'max:1000'],
            'variables.*' => ['present', 'string', 'max:65536'],
            'iterations' => ['sometimes', 'integer', 'min:1', 'max:'.config('runner.max_iterations')],
            'execution_mode' => ['sometimes', 'in:sequential,parallel'],
            'concurrency' => ['sometimes', 'integer', 'min:1', 'max:'.config('runner.max_concurrency')],
            'stop_on_failure' => ['sometimes', 'boolean'],
        ];
    }

    /** @return list<\Closure> */
    public function after(): array
    {
        return [...parent::after(), function (Validator $validator): void {
            if (! preg_match('/\A[A-Za-z0-9._:-]{1,128}\z/', $this->header('Idempotency-Key', ''))) {
                $validator->errors()->add('Idempotency-Key', 'A 1–128 character idempotency key is required.');
            }
            if ($this->input('execution_mode', 'sequential') === 'sequential' && $this->integer('concurrency', 1) !== 1) {
                $validator->errors()->add('concurrency', 'Sequential execution requires concurrency one.');
            }
            foreach (array_keys(is_array($this->input('variables')) ? $this->input('variables') : []) as $key) {
                if (! preg_match('/\A[A-Za-z_][A-Za-z0-9_]*\z/', (string) $key)) {
                    $validator->errors()->add('variables', 'Invalid variable name.');
                }
            }
        }];
    }

    /** @return array<string, mixed> */
    public function configuration(): array
    {
        return ['environment_id' => $this->validated('environment_id'), 'variables' => $this->validated('variables', []),
            'iterations' => $this->integer('iterations', 1), 'execution_mode' => $this->validated('execution_mode', 'sequential'),
            'concurrency' => $this->integer('concurrency', 1), 'stop_on_failure' => $this->boolean('stop_on_failure', true)];
    }
}
