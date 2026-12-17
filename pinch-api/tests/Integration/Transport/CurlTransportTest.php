<?php

declare(strict_types=1);

use App\Data\ApprovedDestination;
use App\Data\TransferResult;
use App\Infrastructure\Http\GuzzleTransport;
use GuzzleHttp\Psr7\Request;
use Tests\Support\HttpFixture;

function fixtureTransfer(string $path, int $timeoutMs = 3000, bool $tls = false): TransferResult
{
    $fixture = HttpFixture::instance();

    return (new GuzzleTransport)->send(new Request('GET', $fixture->url($path, $tls)),
        new ApprovedDestination('fixture.test', $tls ? $fixture->httpsPort : $fixture->httpPort, ['127.0.0.1'], 123), hrtime(true) + $timeoutMs * 1_000_000);
}

it('pins a nonresolving hostname and reports native integer microsecond offsets', function (): void {
    $result = fixtureTransfer('/echo');
    expect($result->errorCode)->toBeNull()->and($result->response->getStatusCode())->toBe(200)
        ->and($result->timing['source'])->toBe('curl_integer_microseconds')
        ->and($result->timing['timings_us']['dns_resolution'])->toBe(123)
        ->and($result->timing['timings_us']['tcp'])->toBeInt()
        ->and($result->timing['timings_us']['ttfb'])->toBeGreaterThan(0)
        ->and($result->timing['timings_us']['download'])->toBeGreaterThanOrEqual(0)
        ->and($result->timing['timings_us']['tls'])->toBeNull();
    expect($result->response->getHeader('Set-Cookie'))->toBe(['one=1', 'two=2']);
    $result->sink->close();
});

it('collects dechunked bytes without requiring Content-Length', function (): void {
    $result = fixtureTransfer('/chunked');
    expect($result->errorCode)->toBeNull()->and($result->sink->bodyBytes)->toBe(36)
        ->and((string) $result->response->getBody())->toBe(str_repeat("hello chunk\n", 3));
    $result->sink->close();
});

it('aborts header body and trailer floods while preserving bounded diagnostics', function (string $path, string $error): void {
    $result = fixtureTransfer($path);
    expect($result->errorCode)->toBe($error)->and($result->sink->bodyBytes)->toBeLessThanOrEqual(10485760)
        ->and($result->timing['timings_us']['transfer_total'])->toBeInt();
    $result->sink->close();
})->with([
    ['/headers', 'response_headers_too_large'],
    ['/header-count', 'response_headers_too_large'],
    ['/overflow', 'response_body_too_large'],
    ['/trailer-overflow', 'response_headers_too_large'],
]);

it('terminates a slow response at its deadline', function (): void {
    $start = hrtime(true);
    $result = fixtureTransfer('/slow', 100);
    expect($result->errorCode)->toBe('timeout')->and($result->timing['timings_us']['ttfb'])->toBeNull()
        ->and((hrtime(true) - $start) / 1e9)->toBeLessThan(1.0);
    $result->sink->close();
});

it('rejects untrusted TLS and measures a verified TLS handshake', function (): void {
    $failed = fixtureTransfer('/echo', tls: true);
    expect($failed->errorCode)->toBe('tls_failed');
    $failed->sink->close();
    config(['execution.ca_bundle' => HttpFixture::instance()->certificate]);
    $verified = fixtureTransfer('/echo', tls: true);
    expect($verified->errorCode)->toBeNull()->and($verified->timing['timings_us']['tls'])->toBeGreaterThan(0);
    $verified->sink->close();
});

it('reports a refused connection without retrying or fabricating phase durations', function (): void {
    $socket = stream_socket_server('tcp://127.0.0.1:0');
    $port = (int) explode(':', stream_socket_get_name($socket, false))[1];
    fclose($socket);
    $result = (new GuzzleTransport)->send(new Request('GET', 'http://fixture.test:'.$port.'/'),
        new ApprovedDestination('fixture.test', $port, ['127.0.0.1'], 0), hrtime(true) + 1_000_000_000);
    expect($result->errorCode)->toBe('connection_failed')->and($result->timing['timings_us']['tcp'])->toBeNull();
    $result->sink->close();
});

it('preserves gzip encoded bytes without decompressing them', function (): void {
    $result = fixtureTransfer('/gzip');
    expect($result->errorCode)->toBeNull()->and(gzdecode((string) $result->response->getBody()))->toBe('compressed payload');
    $result->sink->close();
});

it('spools a maximum-size response without retaining its body in PHP memory', function (): void {
    HttpFixture::instance();
    memory_reset_peak_usage();
    $baseline = memory_get_usage(true);
    $result = fixtureTransfer('/overflow');
    expect($result->errorCode)->toBe('response_body_too_large')
        ->and(memory_get_peak_usage(true) - $baseline)->toBeLessThan(8 * 1024 * 1024);
    $result->sink->close();
});
