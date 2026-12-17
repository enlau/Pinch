<?php

use App\Jobs\PurgeCollectionRuns;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('execution:purge')->hourly()->withoutOverlapping();

Schedule::command('workspaces:purge')->everyMinute()->withoutOverlapping();

Schedule::command('runner:publish-outbox')->everyFiveSeconds()->withoutOverlapping(1);
Schedule::command('runner:reconcile')->everyMinute()->withoutOverlapping(2);
Schedule::job(new PurgeCollectionRuns)->hourly();
Schedule::command('horizon:snapshot')->everyFiveMinutes()->withoutOverlapping();
