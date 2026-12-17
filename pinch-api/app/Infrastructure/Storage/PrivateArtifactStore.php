<?php

declare(strict_types=1);

namespace App\Infrastructure\Storage;

use App\Infrastructure\Http\CappedSink;
use App\Models\ExecutionArtifact;
use App\Models\Upload;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Psr\Http\Message\StreamInterface;
use RuntimeException;
use Throwable;

final class PrivateArtifactStore
{
    public function upload(string $workspaceId, UploadedFile $file): Upload
    {
        $upload = new Upload;
        $upload->id = (string) Str::uuid7();
        $upload->workspace_id = $workspaceId;
        $upload->object_key = 'uploads/'.$workspaceId.'/'.$upload->id;
        $upload->content_type = $file->getMimeType() ?? 'application/octet-stream';
        $upload->size_bytes = $file->getSize();
        $upload->sha256 = hash_file('sha256', $file->getPathname());
        $upload->expires_at = now()->toImmutable()->addHours(config('execution.artifact_ttl_hours'));
        $stream = fopen($file->getPathname(), 'rb');
        try {
            $this->persist($upload->object_key, $stream);
            $upload->save();
        } catch (Throwable $exception) {
            Storage::disk(config('execution.disk'))->delete($upload->object_key);
            throw $exception;
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }

        return $upload;
    }

    public function openUpload(string $workspaceId, string $id): StreamInterface
    {
        $upload = Upload::query()->where('workspace_id', $workspaceId)->where('expires_at', '>', now())->findOrFail($id);
        $stream = Utils::streamFor(Storage::disk(config('execution.disk'))->readStream($upload->object_key));
        if ($stream->getSize() !== $upload->size_bytes || $upload->size_bytes > config('execution.max_body_bytes')) {
            $stream->close();
            throw ValidationException::withMessages(['upload_id' => 'The upload is unavailable or exceeds the size limit.']);
        }

        return $stream;
    }

    /** @return array<string, mixed> */
    public function responseBody(string $workspaceId, CappedSink $sink, bool $forceArtifact = false): array
    {
        $stream = $sink->stream();
        $stream->rewind();
        if (! $forceArtifact && $sink->bodyBytes <= config('execution.inline_bytes')) {
            $bytes = $stream->getContents();
            $text = mb_check_encoding($bytes, 'UTF-8') && ! str_contains($bytes, "\0");

            return ['encoding' => $text ? 'utf-8' : 'base64', 'data' => $text ? $bytes : base64_encode($bytes), 'truncated' => false, 'size_bytes' => $sink->bodyBytes];
        }
        $artifact = new ExecutionArtifact;
        $artifact->id = (string) Str::uuid7();
        $artifact->workspace_id = $workspaceId;
        $artifact->object_key = 'responses/'.$workspaceId.'/'.$artifact->id;
        $artifact->size_bytes = $sink->bodyBytes;
        $artifact->expires_at = now()->toImmutable()->addHours(config('execution.artifact_ttl_hours'));
        $resource = $stream->detach();
        try {
            $this->persist($artifact->object_key, $resource);
            $artifact->save();
        } catch (Throwable $exception) {
            Storage::disk(config('execution.disk'))->delete($artifact->object_key);
            throw $exception;
        } finally {
            if (is_resource($resource)) {
                fclose($resource);
            }
        }

        return ['encoding' => 'artifact', 'artifact_id' => $artifact->id, 'truncated' => false, 'size_bytes' => $sink->bodyBytes, 'expires_at' => $artifact->expires_at->toISOString()];
    }

    /** @param resource $stream */
    private function persist(string $key, mixed $stream): void
    {
        if (! Storage::disk(config('execution.disk'))->put($key, $stream, ['visibility' => 'private'])) {
            throw new RuntimeException('Private artifact storage failed.');
        }
    }
}
