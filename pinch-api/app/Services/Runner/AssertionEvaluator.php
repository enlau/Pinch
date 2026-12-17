<?php

declare(strict_types=1);

namespace App\Services\Runner;

use App\Models\ExecutionArtifact;
use Illuminate\Support\Facades\Storage;
use Throwable;

final class AssertionEvaluator
{
    /** @param list<array<string, mixed>> $assertions @param array<string, mixed>|null $upstream @return array{outcome: string, results: list<array<string, mixed>>} */
    public function handle(array $assertions, ?array $upstream, string $workspaceId): array
    {
        if ($upstream === null) {
            return ['outcome' => 'not_evaluated', 'results' => []];
        }
        $json = null;
        $jsonValid = false;
        if (in_array('json_path', array_column($assertions, 'type'), true)) {
            try {
                $body = $upstream['body'];
                if (($body['size_bytes'] ?? PHP_INT_MAX) <= config('runner.json_assertion_bytes')) {
                    if ($body['encoding'] === 'artifact') {
                        $file = ExecutionArtifact::query()->where('workspace_id', $workspaceId)->where('expires_at', '>', now())->findOrFail($body['artifact_id']);
                        $bytes = Storage::disk(config('execution.disk'))->get($file->object_key);
                    } else {
                        $bytes = $body['encoding'] === 'base64' ? base64_decode($body['data'], true) : $body['data'];
                    }
                    $json = json_decode($bytes, true, 32, JSON_THROW_ON_ERROR);
                    $jsonValid = true;
                }
            } catch (Throwable) {
                $jsonValid = false;
            }
        }
        $results = [];
        foreach ($assertions as $index => $assertion) {
            $exists = true;
            $actual = null;
            if ($assertion['type'] === 'status') {
                $actual = $upstream['status'];
            } elseif ($assertion['type'] === 'header') {
                $actual = [];
                foreach ($upstream['headers'] as $header) {
                    if (strcasecmp($header['name'], $assertion['name']) === 0) {
                        $actual = [...$actual, ...$header['values']];
                    }
                }
                $exists = $actual !== [];
            } else {
                $actual = $json;
                $exists = $jsonValid;
                preg_match_all('/\.([A-Za-z_][A-Za-z0-9_]*)|\[([0-9]+)\]/', $assertion['path'], $parts, PREG_SET_ORDER | PREG_UNMATCHED_AS_NULL);
                foreach ($parts as $part) {
                    $key = $part[1] !== null ? $part[1] : (int) $part[2];
                    if (! is_array($actual) || ! array_key_exists($key, $actual)) {
                        $exists = false;
                        break;
                    }
                    $actual = $actual[$key];
                }
            }
            $expected = $assertion['expected'] ?? null;
            $equals = $assertion['type'] === 'header' ? in_array($expected, $actual, true) : $actual === $expected;
            $passed = $exists && match ($assertion['operator']) {
                'exists' => true, 'equals' => $equals, 'not_equals' => ! $equals,
                'contains' => count(array_filter($actual, fn (string $value): bool => str_contains($value, $expected))) > 0,
                default => false,
            };
            $results[] = ['index' => $index, 'type' => $assertion['type'], 'passed' => $passed];
        }

        return ['outcome' => in_array(false, array_column($results, 'passed'), true) ? 'failed' : 'passed', 'results' => $results];
    }
}
