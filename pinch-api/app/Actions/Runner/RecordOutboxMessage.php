<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Models\CollectionRun;
use App\Models\OutboxMessage;

final class RecordOutboxMessage
{
    public function handle(CollectionRun $run, string $key, ?string $itemId = null, int $delaySeconds = 0): void
    {
        $message = new OutboxMessage;
        $message->workspace_id = $run->workspace_id;
        $message->run_id = $run->id;
        $message->item_id = $itemId;
        $message->event_type = $itemId === null ? 'schedule_run' : 'execute_item';
        $message->event_key = $key;
        $message->available_at = now()->toImmutable()->addSeconds($delaySeconds);
        $message->save();
    }
}
