<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Jobs\ExecuteCollectionRunner;
use App\Jobs\ExecuteRunItem;
use App\Models\OutboxMessage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Throwable;

final class PublishOutboxMessages
{
    public function handle(int $limit = 100, int $budgetSeconds = 20): int
    {
        $published = 0;
        $deadline = hrtime(true) + $budgetSeconds * 1_000_000_000;
        for ($i = 0; $i < $limit && hrtime(true) < $deadline; $i++) {
            $result = DB::transaction(function (): ?bool {
                $message = OutboxMessage::query()->whereNull('published_at')->where('available_at', '<=', now()->format('Y-m-d H:i:s.u'))->orderBy('available_at')->orderBy('id')->lock('FOR UPDATE SKIP LOCKED')->first();
                if ($message === null) {
                    return null;
                }
                $message->publish_attempts++;
                try {
                    $job = $message->item_id === null ? new ExecuteCollectionRunner($message->run_id) : new ExecuteRunItem($message->run_id, $message->item_id);
                    /* Publish before marking: a crash can duplicate delivery, never lose it. */
                    Queue::connection(config('runner.queue_connection'))->push($job, '', config('runner.queue'));
                    $message->published_at = now()->toImmutable();
                } catch (Throwable) {
                    $message->available_at = now()->toImmutable()->addSeconds(min(60, 5 * $message->publish_attempts));
                    Log::warning('runner.outbox_publish_failed', ['message_id' => $message->id]);
                }
                $message->save();

                return $message->published_at !== null;
            }, 1);
            if ($result === null) {
                break;
            }
            $published += (int) $result;
        }

        return $published;
    }
}
