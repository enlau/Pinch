<?php

declare(strict_types=1);

namespace App\Models;

use App\Data\EncryptedSecret;
use App\Data\SecretContext;
use Database\Factories\EnvironmentVariableFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable(['key', 'is_secret', 'enabled'])]
#[Hidden(['value_ciphertext'])]
class EnvironmentVariable extends Model
{
    /** @use HasFactory<EnvironmentVariableFactory> */
    use HasFactory, HasUuids;

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
            'is_secret' => 'boolean',
            'enabled' => 'boolean',
            'lock_version' => 'integer',
        ];
    }

    /** @return BelongsTo<Workspace, $this> */
    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    /** @return BelongsTo<Environment, $this> */
    public function environment(): BelongsTo
    {
        return $this->belongsTo(Environment::class);
    }

    public function secretContext(): SecretContext
    {
        return new SecretContext($this->workspace_id, $this->environment_id, $this->id);
    }

    public function setEncryptedValue(EncryptedSecret $secret): void
    {
        $this->value_ciphertext = $secret->ciphertext;
        $this->key_version = $secret->keyVersion;
    }
}
