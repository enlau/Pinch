<?php

declare(strict_types=1);

use App\Infrastructure\Http\CurlTimingCollector;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use GuzzleHttp\TransferStats;

it('derives phase durations from cumulative offsets without subtracting DNS twice', function (): void {
    $collector = new CurlTimingCollector;
    $collector->record(new TransferStats(new Request('GET', 'https://example.com'), new Response, 0.009, 0, [
        'namelookup_time_us' => 25, 'connect_time_us' => 600, 'appconnect_time_us' => 1400,
        'pretransfer_time_us' => 1500, 'starttransfer_time_us' => 7000, 'total_time_us' => 9000,
    ]), 310);
    expect($collector->result()['timings_us'])->toBe([
        'dns_resolution' => 310, 'curl_namelookup' => 25, 'tcp' => 575, 'tls' => 800,
        'ttfb' => 7000, 'request_and_wait' => 5500, 'download' => 2000, 'transfer_total' => 9000,
    ]);
});

it('preserves fractional milliseconds when only floating point seconds are available', function (): void {
    $collector = new CurlTimingCollector;
    $collector->record(new TransferStats(new Request('GET', 'http://example.com'), new Response, 0.00125, 0, [
        'namelookup_time' => 0.000125, 'connect_time' => 0.000875, 'appconnect_time' => 0,
        'pretransfer_time' => 0.000900, 'starttransfer_time' => 0.001000, 'total_time' => 0.001250,
    ]), 100);
    expect($collector->result()['timings_us']['tcp'])->toBe(750)
        ->and($collector->result()['timings_us']['download'])->toBe(250)
        ->and($collector->result()['source'])->toBe('curl_seconds_converted');
});

it('marks unavailable and invalid phase intervals as null', function (): void {
    $collector = new CurlTimingCollector;
    $collector->record(new TransferStats(new Request('GET', 'https://example.com'), handlerStats: [
        'namelookup_time_us' => 1000, 'connect_time_us' => 500,
    ]), 0);
    expect($collector->result()['timings_us']['tcp'])->toBeNull()
        ->and($collector->result()['timings_us']['ttfb'])->toBeNull()
        ->and($collector->result()['timings_us']['tls'])->toBeNull()
        ->and($collector->result()['availability']['tcp'])->toBe('invalid_or_missing_offsets');
});
