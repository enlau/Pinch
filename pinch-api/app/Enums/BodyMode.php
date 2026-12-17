<?php

declare(strict_types=1);

namespace App\Enums;

enum BodyMode: string
{
    case None = 'none';
    case Json = 'json';
    case Raw = 'raw';
    case Urlencoded = 'urlencoded';
    case Multipart = 'multipart';
    case Binary = 'binary';
}
