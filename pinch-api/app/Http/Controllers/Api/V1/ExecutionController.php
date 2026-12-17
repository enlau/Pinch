<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Execution\ProxyHttpRequest;
use App\Actions\Execution\ValidateRequestDefinition;
use App\Data\ExecutionContext;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\ExecuteHttpRequest;
use App\Http\Resources\ExecutionResource;
use App\Models\SavedRequest;
use App\Models\Workspace;

final class ExecutionController extends Controller
{
    public function store(ExecuteHttpRequest $request, Workspace $workspace, ValidateRequestDefinition $validate, ProxyHttpRequest $proxy): ExecutionResource
    {
        $input = $request->validated();
        if (isset($input['saved_request_id'])) {
            $saved = SavedRequest::query()->where('workspace_id', $workspace->id)->findOrFail($input['saved_request_id']);
            $definition = $saved->only(['definition_version', 'method', 'url_template', 'query_params', 'headers', 'body', 'auth', 'options', 'assertions']);
            $definition['method'] = $saved->method->value;
            $definition['options'] = (array) $saved->options;
        } else {
            $definition = $input['request'];
        }
        $context = new ExecutionContext($workspace->id, (string) $request->user()->getAuthIdentifier(), $input['environment_id'] ?? null, $input['variables'] ?? []);

        return new ExecutionResource($proxy->handle($validate->handle($definition), $context));
    }
}
