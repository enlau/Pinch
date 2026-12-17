<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

final class NormalizeStudioSnapshot
{
    private const NULLABLE_FIELDS = ['activeTabId', 'requestId', 'environmentId', 'fileRef', 'defaultId', 'parentId'];

    /**
     * Restore older snapshots affected by Laravel's empty-string middleware and
     * retain the JSON object shape of the collection node map.
     *
     * @param  array<string, mixed>  $snapshot
     * @return array<string, mixed>
     */
    public function handle(array $snapshot): array
    {
        $snapshot = $this->restoreEmptyStrings($snapshot);
        if (isset($snapshot['collections']) && is_array($snapshot['collections'])) {
            $nodes = $snapshot['collections']['nodes'] ?? [];
            if (is_array($nodes)) {
                $snapshot['collections']['nodes'] = (object) $nodes;
            }
        }

        return $snapshot;
    }

    /** @param array<array-key, mixed> $values
     * @return array<array-key, mixed>
     */
    private function restoreEmptyStrings(array $values): array
    {
        foreach ($values as $key => $value) {
            if (is_array($value)) {
                $values[$key] = $this->restoreEmptyStrings($value);
            } elseif ($value === null && is_string($key) && ! in_array($key, self::NULLABLE_FIELDS, true)) {
                $values[$key] = '';
            }
        }

        return $values;
    }
}
