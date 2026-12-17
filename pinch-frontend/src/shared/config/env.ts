import type { Result } from '@/shared/lib/result'

export interface AppConfig {
  readonly configuredApiBaseUrl: string
  readonly apiBaseUrl: string
  readonly targetOrigin: string
}

export const DEFAULT_API_BASE_URL = 'http://localhost:8000/api/v1/'

export function parseConfig(input: unknown): Result<AppConfig, string> {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, error: 'Set VITE_API_BASE_URL to an absolute HTTP or HTTPS API URL.' }
  }
  try {
    const url = new URL(input.trim())
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return {
        ok: false,
        error:
          'VITE_API_BASE_URL must use HTTP or HTTPS, without credentials, a query, or a fragment.',
      }
    }
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/`
    return {
      ok: true,
      value: {
        configuredApiBaseUrl: input.trim(),
        apiBaseUrl: url.href,
        targetOrigin: url.origin,
      },
    }
  } catch {
    return {
      ok: false,
      error: 'VITE_API_BASE_URL is not a valid absolute URL. Check the host, port, and API path.',
    }
  }
}

export function readConfig(): Result<AppConfig, string> {
  return parseConfig(import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE_URL)
}
