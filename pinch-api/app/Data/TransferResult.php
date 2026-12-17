<?php

declare(strict_types=1);

namespace App\Data;

use App\Infrastructure\Http\CappedSink;
use Psr\Http\Message\ResponseInterface;

final readonly class TransferResult
{
    /** @param array<string, mixed> $timing */
    public function __construct(public ?ResponseInterface $response, public CappedSink $sink, public array $timing, public ?string $errorCode = null) {}
}
