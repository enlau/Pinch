<?php

declare(strict_types=1);

namespace App\Actions\Execution;

use App\Data\CompiledRequest;
use App\Data\ExecutionContext;
use App\Data\RequestDefinition;
use App\Infrastructure\Storage\PrivateArtifactStore;
use GuzzleHttp\Psr7\MultipartStream;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Validation\ValidationException;
use JsonException;
use Psr\Http\Message\StreamInterface;
use Throwable;

final class CompileRequest
{
    public function __construct(private readonly ResolveRequestTemplate $templates, private readonly PrivateArtifactStore $files) {}

    /** @param array<string, string> $variables */
    public function handle(RequestDefinition $definition, ExecutionContext $context, array $variables): CompiledRequest
    {
        $resolve = fn (string $value): string => $this->templates->handle($value, $variables);
        $url = $resolve($definition->urlTemplate);
        if (str_contains($url, '?') || str_contains($url, '#')) {
            $this->invalid('URL templates cannot contain a query or fragment; use query_params.');
        }
        $query = $this->pairs($definition->queryParams, $resolve);
        if ($query !== '') {
            $url .= '?'.$query;
        }
        $headers = [];
        $headerBytes = 0;
        foreach ($definition->headers as $header) {
            if (! ($header['enabled'] ?? true)) {
                continue;
            }
            $name = $resolve($header['name']);
            $value = $resolve($header['value']);
            $this->assertHeader($name, $value);
            $headerBytes += strlen($name) + strlen($value) + 4;
            if ($headerBytes > config('execution.max_header_bytes')) {
                $this->invalid('Request headers exceed the size limit.');
            }
            $headers[strtolower($name)][] = $value;
        }
        if ($definition->auth['type'] !== 'none') {
            if (isset($headers['authorization'])) {
                $this->invalid('Specify either an Authorization header or auth configuration.');
            }
            $lookup = fn (string $name): string => $resolve('{{'.$name.'}}');
            $headers['authorization'] = [$definition->auth['type'] === 'bearer'
                ? 'Bearer '.$lookup($definition->auth['token_variable'])
                : 'Basic '.base64_encode($lookup($definition->auth['username_variable']).':'.$lookup($definition->auth['password_variable']))];
        }
        $body = $definition->body;
        $stream = null;
        $opened = [];
        $contentType = null;
        try {
            switch ($body['mode']) {
                case 'json':
                    $text = $resolve($body['text']);
                    try {
                        json_decode($text, flags: JSON_THROW_ON_ERROR);
                    } catch (JsonException) {
                        $this->invalid('The resolved JSON body is invalid.');
                    }
                    $stream = Utils::streamFor($text);
                    $contentType = 'application/json';
                    break;
                case 'raw':
                    $stream = Utils::streamFor($resolve($body['text']));
                    $contentType = $body['media_type'] ?? 'text/plain';
                    break;
                case 'urlencoded':
                    $stream = Utils::streamFor($this->pairs($body['fields'], $resolve));
                    $contentType = 'application/x-www-form-urlencoded';
                    break;
                case 'binary':
                    $stream = $this->openUpload($context, $body['upload_id']);
                    $opened[] = $stream;
                    $contentType = $body['media_type'] ?? 'application/octet-stream';
                    break;
                case 'multipart':
                    $parts = [];
                    $partBytes = 0;
                    foreach ($body['parts'] as $part) {
                        if (! ($part['enabled'] ?? true)) {
                            continue;
                        }
                        $name = $resolve($part['name']);
                        if (preg_match('/[\x00-\x1f\x7f"\\\\]/', $name)) {
                            $this->invalid('Invalid multipart field name.');
                        }
                        if (isset($part['upload_id'])) {
                            $contents = $this->openUpload($context, $part['upload_id']);
                            $opened[] = $contents;
                            $parts[] = ['name' => $name, 'contents' => $contents, 'filename' => $part['filename'] ?? 'upload.bin'];
                        } else {
                            $contents = $resolve($part['value']);
                            $parts[] = ['name' => $name, 'contents' => $contents];
                        }
                        $partBytes += is_string($contents) ? strlen($contents) : ($contents->getSize() ?? config('execution.max_body_bytes') + 1);
                        if ($partBytes > config('execution.max_body_bytes')) {
                            $this->invalid('The compiled request body exceeds the size limit.');
                        }
                    }
                    $stream = new MultipartStream($parts);
                    $contentType = 'multipart/form-data; boundary='.$stream->getBoundary();
                    if (isset($headers['content-type'])) {
                        $this->invalid('Multipart content type and boundary are generated by the transport.');
                    }
                    break;
                default:
                    $stream = Utils::streamFor('');
            }
            if ($stream->getSize() === null || $stream->getSize() > config('execution.max_body_bytes')) {
                $this->invalid('The compiled request body exceeds the size limit.');
            }
            if ($contentType !== null && ! isset($headers['content-type'])) {
                $headers['content-type'] = [$contentType];
            }
            $bytes = 0;
            foreach ($headers as $name => $values) {
                foreach ($values as $value) {
                    $this->assertHeader($name, $value);
                    $bytes += strlen($name) + strlen($value) + 4;
                }
            }
            if ($bytes > config('execution.max_header_bytes')) {
                $this->invalid('Request headers exceed the size limit.');
            }
            $headers['content-length'] = [(string) $stream->getSize()];
            $headers['expect'] = [''];
            $headers['accept-encoding'] ??= ['identity'];

            return new CompiledRequest(new Request($definition->method->value, $url, $headers, $stream), $definition->timeoutMs, $definition->followRedirects);
        } catch (Throwable $exception) {
            $stream?->close();
            foreach ($opened as $part) {
                $part->close();
            }
            if ($exception instanceof \InvalidArgumentException) {
                $this->invalid('The compiled request is invalid.');
            }
            throw $exception;
        }
    }

    /** @param list<array<string, mixed>> $pairs */
    private function pairs(array $pairs, \Closure $resolve): string
    {
        $result = '';
        foreach ($pairs as $pair) {
            if (($pair['enabled'] ?? true)) {
                $encoded = rawurlencode($resolve($pair['name'])).'='.rawurlencode($resolve($pair['value']));
                if (strlen($result) + strlen($encoded) + 1 > config('execution.max_body_bytes')) {
                    $this->invalid('Compiled fields exceed the size limit.');
                }
                $result .= ($result === '' ? '' : '&').$encoded;
            }
        }

        return $result;
    }

    private function assertHeader(string $name, string $value): void
    {
        if (! preg_match('/\A[!#$%&\x27*+.^_`|~0-9A-Za-z-]+\z/', $name) || preg_match('/[\x00-\x1f\x7f]/', $value)
            || in_array(strtolower($name), ['host', 'content-length', 'transfer-encoding', 'connection', 'proxy-authorization', 'proxy-connection', 'upgrade', 'te', 'trailer', 'expect'], true)) {
            $this->invalid('Invalid or transport-owned request header.');
        }
    }

    private function openUpload(ExecutionContext $context, string $id): StreamInterface
    {
        if ($context->snapshotUploads === null) {
            return $this->files->openUpload($context->workspaceId, $id);
        }
        $encoded = $context->snapshotUploads[$id] ?? null;
        if (! is_string($encoded) || ($bytes = base64_decode($encoded, true)) === false) {
            $this->invalid('The snapshot upload is unavailable.');
        }

        return Utils::streamFor($bytes);
    }

    private function invalid(string $message): never
    {
        throw ValidationException::withMessages(['request' => $message]);
    }
}
