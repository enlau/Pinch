import type { AppConfig } from '@/shared/config/env'
import { limits } from '@/shared/config/limits'
import type { JsonClient, Transport } from '../contracts'
import { BodyLimitError, consumeText } from '../consume-body'
import { classifyTransportFailure, decodeProblem } from '../errors'
import type { TokenAuth } from './auth'

export function createJsonClient(
  config: AppConfig,
  auth: TokenAuth,
  transport: Transport,
  onUnauthorized?: () => void,
): JsonClient {
  return {
    async request(path, decode, options = {}) {
      const base = new URL(config.apiBaseUrl)
      let url: URL
      try {
        url = new URL(path, base)
        if (
          url.origin !== base.origin ||
          !url.pathname.startsWith(base.pathname) ||
          url.username ||
          url.password ||
          url.hash
        ) {
          throw new Error('Outside backend boundary')
        }
      } catch {
        return {
          ok: false,
          error: {
            kind: 'configuration',
            message: 'The API path must stay within the configured backend base URL.',
          },
        }
      }
      const timeoutMs = options.timeoutMs ?? limits.apiTimeoutMs
      if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
        return {
          ok: false,
          error: {
            kind: 'configuration',
            message: 'API timeout must be between 1 and 120000 milliseconds.',
          },
        }
      }
      const controller = new AbortController()
      const signal = options.signal
        ? AbortSignal.any([controller.signal, options.signal])
        : controller.signal
      const timeout = setTimeout(
        () => controller.abort(new DOMException('Timed out', 'TimeoutError')),
        timeoutMs,
      )
      try {
        const headers = new Headers(options.headers)
        headers.set('Accept', 'application/json')
        // Authentication is owned here; caller headers cannot bypass it.
        headers.delete('Authorization')
        const token = auth.getToken()
        if (token) headers.set('Authorization', `Bearer ${token}`)
        const method = options.method ?? 'GET'
        if (method !== 'GET' && typeof document !== 'undefined') {
          const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='))
          if (cookie) {
            try {
              headers.set('X-XSRF-TOKEN', decodeURIComponent(cookie.slice('XSRF-TOKEN='.length)))
            } catch {
              return {
                ok: false,
                error: { kind: 'configuration', message: 'The CSRF cookie is invalid.' },
              }
            }
          }
        }
        const init: RequestInit = {
          method,
          headers,
          signal,
          credentials: 'include',
          redirect: 'error',
        }
        if (options.body !== undefined) {
          if (init.method === 'GET')
            return {
              ok: false,
              error: { kind: 'configuration', message: 'GET API requests cannot contain a body.' },
            }
          headers.set('Content-Type', 'application/json')
          try {
            init.body = JSON.stringify(options.body)
          } catch {
            return {
              ok: false,
              error: { kind: 'configuration', message: 'The API body must be JSON serializable.' },
            }
          }
        }
        signal.throwIfAborted()
        const result = await transport(url, init)
        if (!result.ok) return result
        const response = result.value
        const text = await consumeText(response, limits.apiResponseBytes, signal)
        let payload: unknown = null
        try {
          payload = text ? JSON.parse(text) : null
        } catch {
          if (response.ok)
            return {
              ok: false,
              error: { kind: 'invalid-response', message: 'The API returned invalid JSON.' },
            }
        }
        if (!response.ok) {
          const problem = decodeProblem(payload)
          if (response.status === 401 || response.status === 419) onUnauthorized?.()
          return {
            ok: false,
            error: {
              kind: 'http',
              status: response.status,
              problem,
              message: problem?.detail ?? `API request failed (${response.status}).`,
            },
          }
        }
        try {
          return {
            ok: true,
            value: {
              data: decode(payload),
              status: response.status,
              etag: response.headers.get('ETag'),
            },
          }
        } catch {
          return {
            ok: false,
            error: {
              kind: 'invalid-response',
              message: 'The API response does not match the expected contract.',
            },
          }
        }
      } catch (error) {
        if (error instanceof BodyLimitError)
          return { ok: false, error: { kind: 'limit-exceeded', message: error.message } }
        return { ok: false, error: classifyTransportFailure(signal) }
      } finally {
        clearTimeout(timeout)
      }
    },
  }
}
