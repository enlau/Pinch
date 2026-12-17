<?php

declare(strict_types=1);

namespace App\Infrastructure\Secrets;

use App\Contracts\SecretCipher;
use App\Data\EncryptedSecret;
use App\Data\SecretContext;

final class RunSnapshotCipher
{
    public function __construct(private readonly SecretCipher $cipher) {}

    /** @param array<string, mixed> $data */
    public function encrypt(string $workspace, string $run, string $subject, #[\SensitiveParameter] array $data): EncryptedSecret
    {
        return $this->cipher->encrypt(json_encode($data, JSON_THROW_ON_ERROR), new SecretContext($workspace, $run, $subject));
    }

    /** @return array<string, mixed> */
    public function decrypt(string $workspace, string $run, string $subject, string $ciphertext, string $version): array
    {
        return json_decode($this->cipher->decrypt(new EncryptedSecret($ciphertext, $version), new SecretContext($workspace, $run, $subject)), true, 64, JSON_THROW_ON_ERROR);
    }
}
