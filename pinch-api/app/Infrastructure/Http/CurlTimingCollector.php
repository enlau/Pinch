<?php

declare(strict_types=1);

namespace App\Infrastructure\Http;

use GuzzleHttp\TransferStats;

final class CurlTimingCollector
{
    /** @var array<string, mixed> */
    private array $timing = [];

    public function record(TransferStats $stats, int $dnsResolutionUs): void
    {
        $raw = $stats->getHandlerStats();
        $offsets = [];
        $source = 'curl_integer_microseconds';
        foreach (['namelookup', 'connect', 'appconnect', 'pretransfer', 'starttransfer', 'total'] as $phase) {
            if (isset($raw[$phase.'_time_us'])) {
                $offsets[$phase] = (int) $raw[$phase.'_time_us'];
            } elseif (isset($raw[$phase.'_time'])) {
                $offsets[$phase] = (int) round($raw[$phase.'_time'] * 1_000_000);
                $source = 'curl_seconds_converted';
            } else {
                $offsets[$phase] = null;
            }
        }
        $difference = static function (?int $end, ?int $start): ?int {
            return $end !== null && $start !== null && $end >= $start ? $end - $start : null;
        };
        $connected = ($offsets['connect'] ?? 0) > 0;
        $firstByte = ($offsets['starttransfer'] ?? 0) > 0;
        $tls = $stats->getRequest()->getUri()->getScheme() === 'https';
        $this->timing = [
            'timings_us' => [
                'dns_resolution' => $dnsResolutionUs,
                'curl_namelookup' => $offsets['namelookup'],
                'tcp' => $connected ? $difference($offsets['connect'], $offsets['namelookup']) : null,
                'tls' => $tls && ($offsets['appconnect'] ?? 0) > 0 ? $difference($offsets['appconnect'], $offsets['connect']) : null,
                'ttfb' => $firstByte ? $offsets['starttransfer'] : null,
                'request_and_wait' => $firstByte ? $difference($offsets['starttransfer'], $offsets['pretransfer']) : null,
                'download' => $firstByte ? $difference($offsets['total'], $offsets['starttransfer']) : null,
                'transfer_total' => $offsets['total'],
            ],
            'offsets_us' => $offsets,
            'source' => $source,
            'connection_reused' => false,
            'availability' => ['tcp' => $connected ? 'measured' : 'not_completed', 'tls' => ! $tls ? 'not_applicable' : (($offsets['appconnect'] ?? 0) > 0 ? 'measured' : 'not_completed'), 'ttfb' => $firstByte ? 'measured' : 'not_completed'],
        ];
        foreach (['tcp', 'tls', 'request_and_wait', 'download'] as $phase) {
            $availability = $this->timing['availability'][$phase] ?? ($firstByte ? 'measured' : 'not_completed');
            if ($availability === 'measured' && $this->timing['timings_us'][$phase] === null) {
                $availability = 'invalid_or_missing_offsets';
            }
            $this->timing['availability'][$phase] = $availability;
        }
    }

    /** @return array<string, mixed> */
    public function result(): array
    {
        return $this->timing;
    }
}
