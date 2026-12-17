<?php

declare(strict_types=1);

namespace App\Data;

final readonly class EncryptedSecret
{
    public function __construct(public string $ciphertext, public string $keyVersion) {}
}
