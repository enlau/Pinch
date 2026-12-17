<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

final class PersistRevision
{
    public function check(Model $model, int $expected): void
    {
        abort_unless((int) $model->getAttribute('lock_version') === $expected, 412, 'The resource revision has changed.');
    }

    public function handle(Model $model, int $expected): void
    {
        $this->check($model, $expected);
        $attributes = $model->getDirty();
        $attributes['lock_version'] = $expected + 1;
        $attributes['updated_at'] = now();
        $query = DB::table($model->getTable())->where('id', $model->getKey())->where('lock_version', $expected);
        if ($model->getAttribute('workspace_id') !== null) {
            $query->where('workspace_id', $model->getAttribute('workspace_id'));
        }
        abort_unless($query->update($attributes) === 1, 412, 'The resource revision has changed.');
        $model->refresh();
    }
}
