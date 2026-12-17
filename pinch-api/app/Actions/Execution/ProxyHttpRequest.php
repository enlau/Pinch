<?php

declare(strict_types=1);

namespace App\Actions\Execution;

use App\Contracts\ExecutionLimiter;
use App\Contracts\OutboundTransport;
use App\Data\ExecutionContext;
use App\Data\ExecutionResult;
use App\Data\RequestDefinition;
use App\Exceptions\ExecutionFailure;
use App\Infrastructure\Network\PublicDestinationPolicy;
use App\Infrastructure\Storage\PrivateArtifactStore;
use App\Models\Workspace;
use App\Services\Runner\AssertionEvaluator;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Psr\Http\Message\RequestInterface;

final class ProxyHttpRequest
{
    public function __construct(
        private readonly ResolveExecutionVariables $variables,
        private readonly CompileRequest $compiler,
        private readonly PublicDestinationPolicy $destinations,
        private readonly OutboundTransport $transport,
        private readonly ExecutionLimiter $limiter,
        private readonly PrivateArtifactStore $files,
        private readonly AssertionEvaluator $assertions,
    ) {}

    public function handle(RequestDefinition $definition, ExecutionContext $context): ExecutionResult
    {
        $started = hrtime(true);
        $deadline = $started + $definition->timeoutMs * 1_000_000;
        $executionId = (string) Str::uuid7();
        $workspace = Workspace::query()->whereNull('deactivated_at')->findOrFail($context->workspaceId);
        abort_unless($workspace->members()->whereKey($context->actorId)->exists(), 404);
        abort_unless($workspace->members()->whereKey($context->actorId)->wherePivotIn('role', ['owner', 'admin', 'editor'])->exists(), 403);
        $prefix = $context->capacityPool;
        $config = $prefix === 'runner' ? 'runner' : 'execution';
        $limits = [$prefix.':global' => config($config.'.global_concurrency'), $prefix.':workspace:'.$context->workspaceId => config($config.'.workspace_concurrency')];
        $lease = $this->limiter->acquire($limits);
        $compiled = null;
        $transfer = null;
        $hops = [];
        $upstream = null;
        $error = null;
        try {
            $compiled = $this->compiler->handle($definition, $context, $context->variablesResolved ? $context->variables : $this->variables->handle($context));
            $request = $compiled->request;
            for ($hop = 0; ; $hop++) {
                abort_unless(Workspace::query()->whereKey($context->workspaceId)->whereNull('deactivated_at')->whereHas('members', fn ($query) => $query->where('users.id', $context->actorId)->whereIn('workspace_members.role', ['owner', 'admin', 'editor']))->exists(), 404);
                if (hrtime(true) >= $deadline) {
                    throw new ExecutionFailure('timeout');
                }
                $uri = $this->destinations->normalize((string) $request->getUri());
                $request = $request->withUri($uri);
                $destination = $this->destinations->approve($uri, $deadline);
                $originKey = 'origin:'.$this->origin($request);
                $originLease = $this->limiter->acquire([$originKey => config('execution.origin_concurrency')]);
                try {
                    $context->beforeSend?->__invoke();
                    $transfer = $this->transport->send($request, $destination, $deadline);
                } finally {
                    $this->limiter->release($originLease, [$originKey]);
                }
                $hops[] = $transfer->timing + ['status' => $transfer->response?->getStatusCode(), 'bytes_received' => $transfer->sink->bodyBytes, 'header_bytes' => $transfer->sink->headerBytes];
                if ($transfer->errorCode !== null) {
                    throw new ExecutionFailure($transfer->errorCode);
                }
                $response = $transfer->response;
                $redirect = in_array($response->getStatusCode(), [301, 302, 303, 307, 308], true) && $response->hasHeader('Location');
                if (! $redirect || ! $compiled->followRedirects) {
                    $headers = [];
                    foreach ($response->getHeaders() as $name => $values) {
                        $headers[] = ['name' => $name, 'values' => $values];
                    }
                    $upstream = ['status' => $response->getStatusCode(), 'headers' => $headers, 'body' => $this->files->responseBody($context->workspaceId, $transfer->sink, $context->retainResponse)];
                    break;
                }
                if ($hop >= config('execution.max_redirects')) {
                    throw new ExecutionFailure('redirect_limit');
                }
                $location = $response->getHeaderLine('Location');
                if (preg_match('/[\x00-\x20\x7f\\\\]/', $location)) {
                    throw new ExecutionFailure('invalid_redirect');
                }
                try {
                    $next = UriResolver::resolve($uri, new Uri($location));
                } catch (\InvalidArgumentException) {
                    throw new ExecutionFailure('invalid_redirect');
                }
                $nextRequest = $request->withUri($next);
                if ($this->origin($request) !== $this->origin($nextRequest)) {
                    /* Custom headers can carry credentials too; retain only generated representation headers. */
                    $headers = array_intersect_key($request->getHeaders(), array_flip(['content-type', 'content-length', 'accept-encoding']));
                    $nextRequest = new Request($request->getMethod(), $next, $headers, $request->getBody());
                }
                if (($response->getStatusCode() === 303 && $request->getMethod() !== 'HEAD')
                    || (in_array($response->getStatusCode(), [301, 302], true) && $request->getMethod() === 'POST')) {
                    $nextRequest = new Request('GET', $next, array_diff_key($nextRequest->getHeaders(), array_flip(['content-type', 'content-length'])));
                }
                $request = $nextRequest;
                $transfer->sink->close();
                $transfer = null;
            }
        } catch (ExecutionFailure $failure) {
            $error = $failure->errorCode;
        } finally {
            $transfer?->sink->close();
            $compiled?->request->getBody()->close();
            $this->limiter->release($lease, array_keys($limits));
        }
        $assertions = $this->assertions->handle($definition->assertions, $upstream, $context->workspaceId);
        $wall = (int) round((hrtime(true) - $started) / 1000);
        $timings = $hops === [] ? ['dns_resolution' => null, 'tcp' => null, 'tls' => null, 'ttfb' => null, 'download' => null, 'transfer_total' => null] : $hops[array_key_last($hops)]['timings_us'] ?? ['dns_resolution' => null, 'tcp' => null, 'tls' => null, 'ttfb' => null, 'download' => null, 'transfer_total' => null];
        $timings['execution_wall'] = $wall;
        Log::info('execution.completed', ['execution_id' => $executionId, 'outcome' => $error ?? 'response_received', 'duration_us' => $wall, 'hop_count' => count($hops)]);

        return new ExecutionResult($executionId, $error === null ? 'response_received' : 'failed', $upstream, ['timings_us' => $timings, 'hops' => $hops, 'assertion_outcome' => $assertions['outcome'], 'assertions' => $assertions['results']], $error);
    }

    private function origin(RequestInterface $request): string
    {
        $uri = $request->getUri();

        return $uri->getScheme().'://'.strtolower($uri->getHost()).':'.($uri->getPort() ?? ($uri->getScheme() === 'https' ? 443 : 80));
    }
}
