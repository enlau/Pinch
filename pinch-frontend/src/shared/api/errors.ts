import { isRecord } from '@/shared/lib/result'
import type { ProblemDetails, TransportError } from './contracts'

export function classifyTransportFailure(signal?: AbortSignal | null): TransportError {
  if (signal?.aborted) {
    const timedOut = signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError'
    return {
      kind: timedOut ? 'timeout' : 'aborted',
      message: timedOut ? 'The API request timed out.' : 'The API request was cancelled.',
    }
  }
  return {
    kind: 'network',
    message: 'Could not reach the API. Check its address, availability, and browser access policy.',
  }
}

export function decodeProblem(value: unknown): ProblemDetails | null {
  if (
    !isRecord(value) ||
    typeof value.type !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.status !== 'number' ||
    typeof value.detail !== 'string'
  )
    return null
  return {
    type: value.type,
    title: value.title,
    status: value.status,
    detail: value.detail,
    traceId: typeof value.trace_id === 'string' ? value.trace_id : null,
    ...(isRecord(value.errors)
      ? {
          errors: Object.fromEntries(
            Object.entries(value.errors).filter(
              (entry): entry is [string, string[]] =>
                Array.isArray(entry[1]) && entry[1].every((message) => typeof message === 'string'),
            ),
          ),
        }
      : {}),
  }
}
