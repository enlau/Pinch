<?php

declare(strict_types=1);

namespace App\Contracts;

use App\Data\EncryptedSecret;
use App\Data\SecretContext;
use SensitiveParameter;

interface SecretCipher
{
    public function encrypt(#[SensitiveParameter] string $plaintext, SecretContext $context): EncryptedSecret;

    public function decrypt(EncryptedSecret $secret, SecretContext $context): string;
}
