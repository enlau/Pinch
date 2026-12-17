<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Models\User;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class SaveStudioSnapshot
{
    public function __construct(private readonly NormalizeStudioSnapshot $normalizeSnapshot) {}

    /** @param array<string, mixed> $snapshot */
    public function handle(User $user, array $snapshot, ?int $expectedVersion): int
    {
        $encoded = json_encode($this->normalizeSnapshot->handle($snapshot), JSON_THROW_ON_ERROR);
        if (strlen($encoded) > 5_242_880) {
            throw ValidationException::withMessages(['snapshot' => ['The studio snapshot must be no larger than 5 MiB.']]);
        }

        return DB::transaction(function () use ($user, $encoded, $expectedVersion): int {
            DB::table('users')->where('id', $user->id)->lockForUpdate()->first();
            $existing = DB::table('studio_snapshots')->where('user_id', $user->id)->first();
            $currentVersion = $existing === null ? 0 : (int) $existing->lock_version;
            if ($expectedVersion !== null) {
                abort_unless($expectedVersion === $currentVersion, 412, 'The studio snapshot revision has changed.');
            }
            $version = $currentVersion + 1;
            DB::table('studio_snapshots')->updateOrInsert(
                ['user_id' => $user->id],
                ['encrypted_snapshot' => Crypt::encryptString($encoded), 'lock_version' => $version, 'created_at' => $existing === null ? now() : $existing->created_at, 'updated_at' => now()],
            );

            return $version;
        });
    }
}
