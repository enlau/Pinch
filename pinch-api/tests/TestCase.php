<?php

declare(strict_types=1);

namespace Tests;

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use RuntimeException;

abstract class TestCase extends BaseTestCase
{
    public function createApplication(): Application
    {
        $app = parent::createApplication();
        $connection = $app['config']->get('database.default');
        $database = $app['config']->get('database.connections.pgsql_testing.database');
        if (! $app->environment('testing') || $connection !== 'pgsql_testing'
            || ! is_string($database) || ! str_ends_with($database, '_testing')) {
            throw new RuntimeException('Tests require pgsql_testing and a database ending in _testing. Refusing to migrate.');
        }
        $actual = $app['db']->connection()->selectOne('select current_database() as name');
        if ($actual->name !== $database) {
            throw new RuntimeException('Testing database identity mismatch. Refusing to migrate.');
        }

        return $app;
    }
}
