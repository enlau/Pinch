<?php

declare(strict_types=1);

namespace App\Actions\SavedRequests;

use App\Actions\Execution\ValidateRequestDefinition;
use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Collection;
use App\Models\SavedRequest;
use App\Models\User;
use App\Models\Workspace;

final class SaveRequest
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions, private readonly ValidateRequestDefinition $definitions) {}

    /** @param array<string, mixed> $data */
    public function handle(Workspace $workspace, User $actor, Collection $collection, array $data, ?SavedRequest $existing = null, ?int $revision = null): SavedRequest
    {
        return $this->scope->handle($workspace, $actor, 'manageCollections', function (Workspace $locked) use ($collection, $data, $existing, $revision): SavedRequest {
            $parent = $locked->collections()->lockForUpdate()->findOrFail($collection->id);
            $saved = $existing === null ? new SavedRequest : $parent->savedRequests()->where('workspace_id', $locked->id)->lockForUpdate()->findOrFail($existing->id);
            if ($existing !== null) {
                $this->revisions->check($saved, $revision);
            }
            if (isset($data['name'])) {
                $saved->name = $data['name'];
            }
            if (isset($data['definition'])) {
                $definition = $this->definitions->handle($data['definition']);
                $uploads = array_filter([$definition->body['upload_id'] ?? null, ...array_column($definition->body['parts'] ?? [], 'upload_id')]);
                foreach (array_unique($uploads) as $id) {
                    $locked->uploads()->where('expires_at', '>', now())->findOrFail($id);
                }
                $saved->fill(['method' => $definition->method, 'url_template' => $definition->urlTemplate, 'headers' => $definition->headers,
                    'query_params' => $definition->queryParams, 'body' => $definition->body, 'auth' => $definition->auth,
                    'options' => (object) ['timeout_ms' => $definition->timeoutMs, 'follow_redirects' => $definition->followRedirects], 'assertions' => $definition->assertions]);
            }
            if ($existing === null) {
                $saved->workspace_id = $locked->id;
                $saved->collection_id = $parent->id;
                $saved->position = ((int) $parent->savedRequests()->max('position')) + 1024;
                $saved->save();
                $this->revisions->handle($parent, $parent->lock_version);
            } else {
                $this->revisions->handle($saved, $revision);
            }

            return $saved->refresh();
        });
    }
}
