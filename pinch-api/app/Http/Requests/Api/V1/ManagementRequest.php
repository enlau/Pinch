<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Validator;

abstract class ManagementRequest extends FormRequest
{
    /** @return array<string, list<string>> */
    abstract public function rules(): array;

    protected string $ability;

    protected bool $conditional = false;

    public function authorize(): bool
    {
        Gate::authorize($this->ability, $this->route('workspace'));
        if ($this->conditional) {
            $this->revision();
        }

        return true;
    }

    public function revision(): int
    {
        $header = $this->header('If-Match');
        abort_if($header === null, 428, 'A current If-Match ETag is required.');
        abort_unless(preg_match('/\A"([1-9][0-9]{0,17})"\z/', $header, $matches) === 1, 412, 'If-Match must contain one strong revision ETag.');

        return (int) $matches[1];
    }

    /** @return list<\Closure> */
    public function after(): array
    {
        return [function (Validator $validator): void {
            $allowed = array_filter(array_keys($this->rules()), static fn (string $key): bool => ! str_contains($key, '.'));
            if (array_diff(array_keys($this->all()), $allowed)) {
                $validator->errors()->add('request', 'Unknown or protected fields were supplied.');
            }
        }];
    }
}
