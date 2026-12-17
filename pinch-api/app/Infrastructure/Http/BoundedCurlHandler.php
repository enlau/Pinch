<?php

declare(strict_types=1);

namespace App\Infrastructure\Http;

use App\Data\ApprovedDestination;
use App\Exceptions\ExecutionFailure;
use CurlHandle;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Promise\PromiseInterface;
use GuzzleHttp\Psr7\Response;
use GuzzleHttp\TransferStats;
use Psr\Http\Message\RequestInterface;
use Throwable;

/** One fresh, pinned connection. Callbacks abort before unbounded buffering is possible. */
final class BoundedCurlHandler
{
    public function __construct(
        private readonly ApprovedDestination $destination,
        private readonly CappedSink $sink,
        private readonly CurlTimingCollector $timing,
        private readonly int $deadlineNs,
    ) {}

    /** @param array<string, mixed> $options */
    public function __invoke(RequestInterface $request, array $options): PromiseInterface
    {
        $remainingMs = (int) floor(($this->deadlineNs - hrtime(true)) / 1e6);
        if ($remainingMs <= 0) {
            return Create::rejectionFor(new ExecutionFailure('timeout'));
        }
        $handle = curl_init();
        $status = 0;
        $headers = [];
        $headersComplete = false;
        $callbackError = null;
        $response = null;
        $requestBody = $request->getBody();
        $requestBody->rewind();
        $lines = [];
        foreach ($request->getHeaders() as $name => $values) {
            foreach ($values as $value) {
                $lines[] = $name.': '.$value;
            }
        }
        $url = (string) $request->getUri();
        if ($url === '') {
            return Create::rejectionFor(new ExecutionFailure('invalid_request'));
        }
        $settings = [
            CURLOPT_URL => $url,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_MAXREDIRS => 0,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_PROXY => '',
            CURLOPT_NETRC => false,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
            CURLOPT_FRESH_CONNECT => true,
            CURLOPT_FORBID_REUSE => true,
            CURLOPT_RESOLVE => $this->destination->resolveEntries(),
            CURLOPT_TIMEOUT_MS => $remainingMs,
            CURLOPT_CONNECTTIMEOUT_MS => min(config('execution.connect_timeout_ms'), $remainingMs),
            CURLOPT_NOSIGNAL => true,
            CURLOPT_HTTPHEADER => $lines,
            CURLOPT_HTTP_CONTENT_DECODING => false,
            CURLOPT_HEADERFUNCTION => function (CurlHandle $handle, string $line) use (&$status, &$headers, &$headersComplete, &$callbackError, $request): int {
                if (! $this->sink->acceptHeader($line)) {
                    return 0;
                }
                if (preg_match('/\AHTTP\/\S+ ([0-9]{3})/', $line, $match)) {
                    $status = (int) $match[1];
                    $headers = [];
                    $headersComplete = false;
                } elseif (trim($line) === '') {
                    $headersComplete = true;
                    $declared = $headers['content-length'][0] ?? null;
                    if ($request->getMethod() !== 'HEAD' && ! in_array($status, [204, 304], true)
                        && $declared !== null && (float) $declared > config('execution.max_body_bytes')) {
                        $this->sink->errorCode = 'response_body_too_large';

                        return 0;
                    }
                } elseif (! $headersComplete) {
                    $pieces = explode(':', $line, 2);
                    if (count($pieces) !== 2 || ! preg_match('/\A[!#$%&\x27*+.^_`|~0-9A-Za-z-]+\z/', $pieces[0])) {
                        $callbackError = 'invalid_response_headers';

                        return 0;
                    }
                    $headers[strtolower($pieces[0])][] = trim($pieces[1]);
                }

                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => function (CurlHandle $handle, string $chunk) use (&$callbackError): int {
                try {
                    return $this->sink->write($chunk);
                } catch (Throwable) {
                    $callbackError = 'response_storage_failed';

                    return 0;
                }
            },
        ];
        if ($request->getMethod() === 'HEAD') {
            $settings[CURLOPT_NOBODY] = true;
        } elseif (($requestBody->getSize() ?? 0) > 0) {
            $settings[CURLOPT_UPLOAD] = true;
            $settings[CURLOPT_INFILESIZE] = $requestBody->getSize();
            $settings[CURLOPT_READFUNCTION] = function (CurlHandle $handle, mixed $stream, int $length) use ($requestBody, &$callbackError): string {
                try {
                    return $requestBody->read($length);
                } catch (Throwable) {
                    $callbackError = 'request_body_read_failed';

                    return '';
                }
            };
        }
        if (config('execution.ca_bundle') !== null) {
            $settings[CURLOPT_CAINFO] = config('execution.ca_bundle');
        }
        $settings[CURLOPT_CUSTOMREQUEST] = $request->getMethod();
        try {
            curl_setopt_array($handle, $settings);
            curl_exec($handle);
            $errno = curl_errno($handle);
            $raw = curl_getinfo($handle);
            foreach (['namelookup' => CURLINFO_NAMELOOKUP_TIME_T, 'connect' => CURLINFO_CONNECT_TIME_T,
                'appconnect' => CURLINFO_APPCONNECT_TIME_T, 'pretransfer' => CURLINFO_PRETRANSFER_TIME_T,
                'starttransfer' => CURLINFO_STARTTRANSFER_TIME_T, 'total' => CURLINFO_TOTAL_TIME_T] as $phase => $option) {
                $raw[$phase.'_time_us'] = curl_getinfo($handle, $option);
            }
            $error = $this->sink->errorCode ?? $callbackError ?? match ($errno) {
                0 => null,
                CURLE_OPERATION_TIMEDOUT => 'timeout',
                CURLE_COULDNT_RESOLVE_HOST => 'dns_failed',
                CURLE_COULDNT_CONNECT => 'connection_failed',
                CURLE_SSL_CACERT, CURLE_SSL_CONNECT_ERROR => 'tls_failed',
                default => 'transport_failed',
            };
            if ($status >= 200 && $headersComplete) {
                $response = new Response($status, $headers, $this->sink->stream());
            }
            $this->timing->record(new TransferStats($request, $response, $raw['total_time'], $errno, $raw), $this->destination->dnsResolutionUs);
            if ($error !== null || $response === null) {
                return Create::rejectionFor(new ExecutionFailure($error ?? 'invalid_response'));
            }
            $this->sink->stream()->rewind();

            return Create::promiseFor($response);
        } catch (Throwable) {
            return Create::rejectionFor(new ExecutionFailure('transport_failed'));
        } finally {
            curl_close($handle);
        }
    }
}
