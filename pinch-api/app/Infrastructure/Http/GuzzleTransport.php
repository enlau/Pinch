<?php

declare(strict_types=1);

namespace App\Infrastructure\Http;

use App\Contracts\OutboundTransport;
use App\Data\ApprovedDestination;
use App\Data\TransferResult;
use App\Exceptions\ExecutionFailure;
use GuzzleHttp\Client;
use Psr\Http\Message\RequestInterface;

final class GuzzleTransport implements OutboundTransport
{
    public function send(RequestInterface $request, ApprovedDestination $destination, int $deadlineNs): TransferResult
    {
        $sink = new CappedSink(config('execution.max_body_bytes'), config('execution.max_header_bytes'), config('execution.max_headers'));
        $timing = new CurlTimingCollector;
        $client = new Client(['handler' => new BoundedCurlHandler($destination, $sink, $timing, $deadlineNs)]);
        try {
            $response = $client->send($request, ['allow_redirects' => false, 'http_errors' => false, 'decode_content' => false, 'proxy' => '', 'cookies' => false]);

            return new TransferResult($response, $sink, $timing->result());
        } catch (ExecutionFailure $failure) {
            return new TransferResult(null, $sink, $timing->result(), $failure->errorCode);
        }
    }
}
