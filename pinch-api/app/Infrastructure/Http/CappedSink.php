<?php

declare(strict_types=1);

namespace App\Infrastructure\Http;

use GuzzleHttp\Psr7\Utils;
use Psr\Http\Message\StreamInterface;

final class CappedSink
{
    private StreamInterface $stream;

    public int $bodyBytes = 0;

    public int $headerBytes = 0;

    private int $headerCount = 0;

    public ?string $errorCode = null;

    public function __construct(private readonly int $bodyLimit = 10485760, private readonly int $headerLimit = 32768, private readonly int $maxHeaders = 100)
    {
        $this->stream = Utils::streamFor(fopen('php://temp/maxmemory:262144', 'w+b'));
    }

    public function acceptHeader(string $line): bool
    {
        $this->headerBytes += strlen($line);
        if (str_contains($line, ':') && ! str_starts_with($line, 'HTTP/')) {
            $this->headerCount++;
        }
        if ($this->headerBytes > $this->headerLimit || $this->headerCount > $this->maxHeaders) {
            $this->errorCode = 'response_headers_too_large';

            return false;
        }

        return true;
    }

    public function write(string $chunk): int
    {
        $length = strlen($chunk);
        if ($this->bodyBytes + $length > $this->bodyLimit) {
            $this->errorCode = 'response_body_too_large';

            return 0;
        }
        $written = $this->stream->write($chunk);
        $this->bodyBytes += $written;

        return $written;
    }

    public function stream(): StreamInterface
    {
        return $this->stream;
    }

    public function close(): void
    {
        $this->stream->close();
    }
}
