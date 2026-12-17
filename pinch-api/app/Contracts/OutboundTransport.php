<?php

declare(strict_types=1);

namespace App\Contracts;

use App\Data\ApprovedDestination;
use App\Data\TransferResult;
use Psr\Http\Message\RequestInterface;

interface OutboundTransport
{
    public function send(RequestInterface $request, ApprovedDestination $destination, int $deadlineNs): TransferResult;
}
