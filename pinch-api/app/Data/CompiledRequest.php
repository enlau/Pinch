<?php

declare(strict_types=1);

namespace App\Data;

use Psr\Http\Message\RequestInterface;

final readonly class CompiledRequest
{
    public function __construct(public RequestInterface $request, public int $timeoutMs, public bool $followRedirects) {}
}
