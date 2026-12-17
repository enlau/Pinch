<?php

declare(strict_types=1);

namespace App\Http\Responses;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class ProblemDetails
{
    public static function render(Response $response, Throwable $exception, Request $request): Response
    {
        if (! $request->is('api/*')) {
            return $response;
        }

        $status = $response->getStatusCode();
        $title = Response::$statusTexts[$status] ?? 'Request failed';
        $data = [
            'type' => 'about:blank',
            'title' => $title,
            'status' => $status,
            'detail' => match ($status) {
                401 => 'A valid bearer token is required.',
                403 => 'You do not have permission to perform this action.',
                404 => 'The requested resource was not found.',
                422 => 'The submitted data is invalid.',
                429 => 'Too many requests. Try again later.',
                default => $status >= 500 ? 'An unexpected server error occurred.' : $title,
            },
            'instance' => $request->getPathInfo(),
            'trace_id' => (string) Str::uuid7(),
        ];
        if ($exception instanceof ValidationException) {
            $data['errors'] = $exception->errors();
        }

        $headers = $response->headers->all();
        unset($headers['content-type'], $headers['content-length']);
        $headers['Content-Type'] = 'application/problem+json';
        $headers['Cache-Control'] = 'private, no-store';
        if ($status === 401) {
            $headers['WWW-Authenticate'] = 'Bearer';
        }

        return new JsonResponse($data, $status, $headers);
    }
}
