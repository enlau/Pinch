<?php

declare(strict_types=1);

namespace App\Exceptions;

use RuntimeException;

final class ExecutionFailure extends RuntimeException
{
    public function __construct(public readonly string $errorCode)
    {
        parent::__construct('Outbound execution failed: '.$errorCode);
    }
}
