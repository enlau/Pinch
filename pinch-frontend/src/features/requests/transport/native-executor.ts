import { BodyLimitError } from '@/shared/lib/body-limit-error'
import type { CompiledRequest } from '../compiler/compile-request'
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024
export interface ResponseSink {
  begin(response: Response): void
  append(bytes: Uint8Array<ArrayBuffer>): void
  finish(failure: string | null): void
}
export interface ExecutionContext {
  signal: AbortSignal
  onProgress(bytes: number): void
  onMilestone?(phase: 'fetch' | 'headers' | 'body', at: number): void
}
export async function executeNative(
  request: CompiledRequest,
  context: ExecutionContext,
  sink: ResponseSink,
  fetcher: typeof fetch = fetch,
) {
  let reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>> | undefined
  let bytes = 0
  const abort = () => {
    void reader?.cancel().catch(() => {})
  }
  context.signal.addEventListener('abort', abort, { once: true })
  try {
    context.signal.throwIfAborted()
    // This adapter has no management client, token provider, or default auth headers.
    context.onMilestone?.('fetch', performance.now())
    const response = await fetcher(request.url, {
      method: request.method,
      headers: new Headers(request.headers),
      body: request.body,
      credentials: request.credentials,
      redirect: request.redirect,
      mode: 'cors',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: context.signal,
    })
    context.signal.throwIfAborted()
    if (response.type === 'opaque' || response.type === 'opaqueredirect')
      throw new Error('The browser did not expose this response.')
    context.onMilestone?.('headers', performance.now())
    sink.begin(response)
    if (response.body) {
      reader = response.body.getReader()
      while (true) {
        context.signal.throwIfAborted()
        const chunk = await reader.read()
        context.signal.throwIfAborted()
        if (chunk.done) break
        if (bytes + chunk.value.byteLength > MAX_RESPONSE_BYTES)
          throw new BodyLimitError('Response exceeds the 10 MiB limit. Partial body retained.')
        sink.append(chunk.value)
        bytes += chunk.value.byteLength
        context.onProgress(bytes)
      }
    }
    context.onMilestone?.('body', performance.now())
    sink.finish(null)
    return { status: response.status, decodedBodyBytes: bytes }
  } catch (error) {
    sink.finish(
      context.signal.aborted
        ? 'Response interrupted. Partial body retained.'
        : error instanceof Error && /(?:limit|budget)/.test(error.message)
          ? error.message
          : 'Network, CORS, or redirect policy prevented completion.',
    )
    throw error
  } finally {
    context.signal.removeEventListener('abort', abort)
    if (reader) {
      try {
        await reader.cancel()
      } catch {
        /* Network failures can also reject cancellation. */
      } finally {
        reader.releaseLock()
      }
    }
  }
}
