<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Actions\Execution\ResolveExecutionVariables;
use App\Actions\Execution\ValidateRequestDefinition;
use App\Actions\Workspaces\WithinWorkspace;
use App\Data\ExecutionContext;
use App\Infrastructure\Secrets\RunSnapshotCipher;
use App\Infrastructure\Storage\PrivateArtifactStore;
use App\Models\Collection;
use App\Models\CollectionRun;
use App\Models\CollectionRunItem;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class StartCollectionRun
{
    public function __construct(
        private readonly WithinWorkspace $scope,
        private readonly ResolveExecutionVariables $variables,
        private readonly ValidateRequestDefinition $definitions,
        private readonly RunSnapshotCipher $cipher,
        private readonly PrivateArtifactStore $files,
        private readonly RecordOutboxMessage $outbox,
    ) {}

    /** @param array<string, mixed> $input */
    public function handle(Workspace $workspace, User $actor, Collection|string $collection, string $key, #[\SensitiveParameter] array $input): CollectionRun
    {
        $collectionId = $collection instanceof Collection ? $collection->id : $collection;

        return $this->scope->handle($workspace, $actor, 'startRun', function (Workspace $locked) use ($actor, $collectionId, $key, $input): CollectionRun {
            $canonical = $this->canonical(['collection_id' => $collectionId, ...$input]);
            $hash = hash_hmac('sha256', $canonical, config('app.key'));
            $existing = CollectionRun::query()->where('workspace_id', $locked->id)->where('requested_by', $actor->id)->where('idempotency_key', $key)->first([...CollectionRun::metadataColumns(), 'input_hash']);
            if ($existing !== null) {
                $hashes = array_map(fn (string $key): string => hash_hmac('sha256', $canonical, $key), [config('app.key'), ...config('app.previous_keys', [])]);
                abort_unless(in_array($existing->input_hash, $hashes, true), 409, 'The idempotency key was used for different input.');

                return $existing;
            }
            $parent = $locked->collections()->findOrFail($collectionId);
            $requests = $parent->savedRequests()->orderBy('position')->orderBy('id')->limit(config('runner.max_requests') + 1)->get();
            $iterations = $input['iterations'];
            if ($requests->isEmpty() || $requests->count() > config('runner.max_requests') || $requests->count() * $iterations > config('runner.max_items')) {
                throw ValidationException::withMessages(['collection' => 'The collection is empty or exceeds runner item limits.']);
            }
            $resolved = $this->variables->handle(new ExecutionContext($locked->id, $actor->id, $input['environment_id'], $input['variables']));
            $uploads = [];
            $definitions = [];
            $size = strlen(json_encode($resolved, JSON_THROW_ON_ERROR));
            foreach ($requests as $saved) {
                $definition = $saved->only(['definition_version', 'url_template', 'headers', 'query_params', 'body', 'auth', 'assertions']);
                $definition['method'] = $saved->method->value;
                $definition['options'] = (array) $saved->options;
                $this->definitions->handle($definition);
                $size += strlen(json_encode($definition, JSON_THROW_ON_ERROR)) * $iterations;
                $ids = array_filter([$definition['body']['upload_id'] ?? null, ...array_column($definition['body']['parts'] ?? [], 'upload_id')]);
                foreach ($ids as $id) {
                    if (isset($uploads[$id])) {
                        continue;
                    }
                    $stream = $this->files->openUpload($locked->id, $id);
                    try {
                        $uploads[$id] = base64_encode($stream->getContents());
                    } finally {
                        $stream->close();
                    }
                    $size += strlen($uploads[$id]);
                    if ($size > config('runner.max_snapshot_bytes')) {
                        throw ValidationException::withMessages(['collection' => 'The encrypted snapshot budget is exceeded.']);
                    }
                }
                if ($size > config('runner.max_snapshot_bytes')) {
                    throw ValidationException::withMessages(['collection' => 'The encrypted snapshot budget is exceeded.']);
                }
                $definitions[$saved->id] = $definition;
            }
            $run = new CollectionRun;
            $run->id = (string) Str::uuid7();
            $run->workspace_id = $locked->id;
            $run->collection_id = $parent->id;
            $run->requested_by = $actor->id;
            $run->environment_id = $input['environment_id'];
            $run->execution_mode = $input['execution_mode'];
            $run->concurrency = $input['concurrency'];
            $run->stop_on_failure = $input['stop_on_failure'];
            $run->idempotency_key = $key;
            $run->input_hash = $hash;
            $run->total_count = $requests->count() * $iterations;
            $run->counts = ['queued' => $run->total_count];
            $run->snapshot_expires_at = now()->toImmutable()->addHours(config('runner.snapshot_hours'));
            $run->deadline_at = now()->toImmutable()->addSeconds(config('runner.lifetime_seconds'));
            $run->expires_at = now()->toImmutable()->addDays(config('runner.retention_days'));
            $snapshot = $this->cipher->encrypt($locked->id, $run->id, $run->id, ['variables' => $resolved, 'uploads' => $uploads]);
            $run->snapshot_ciphertext = $snapshot->ciphertext;
            $run->key_version = $snapshot->keyVersion;
            $run->save();
            for ($iteration = 0; $iteration < $iterations; $iteration++) {
                foreach ($requests as $sequence => $saved) {
                    $item = new CollectionRunItem;
                    $item->id = (string) Str::uuid7();
                    $item->workspace_id = $locked->id;
                    $item->run_id = $run->id;
                    $item->source_request_id = $saved->id;
                    $item->source_revision = $saved->lock_version;
                    $item->sequence = $sequence;
                    $item->iteration = $iteration;
                    $secret = $this->cipher->encrypt($locked->id, $run->id, $item->id, $definitions[$saved->id]);
                    $item->definition_ciphertext = $secret->ciphertext;
                    $item->key_version = $secret->keyVersion;
                    $item->save();
                }
            }
            $this->outbox->handle($run, 'start:'.$run->id);

            return $run->refresh();
        });
    }

    /** @param array<string, mixed> $input */
    private function canonical(array $input): string
    {
        $sort = function (mixed $value) use (&$sort): mixed {
            if (! is_array($value)) {
                return $value;
            }
            if (! array_is_list($value)) {
                ksort($value);
            }

            return array_map($sort, $value);
        };

        return json_encode($sort($input), JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
    }
}
