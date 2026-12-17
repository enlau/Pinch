import type { Result } from '@/shared/lib/result'

export type TransportError = { kind: 'network' | 'aborted' | 'timeout'; message: string }
export type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>
export type Transport = (url: URL, init: RequestInit) => Promise<Result<Response, TransportError>>

export interface ProblemDetails {
  type: string
  title: string
  status: number
  detail: string
  traceId: string | null
  errors?: Record<string, string[]>
}

export type ApiError =
  | TransportError
  | { kind: 'http'; status: number; message: string; problem: ProblemDetails | null }
  | { kind: 'configuration' | 'invalid-response' | 'limit-exceeded'; message: string }

export interface ApiResponse<T> {
  data: T
  status: number
  etag: string | null
}

export interface JsonRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  headers?: HeadersInit
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
}

export interface JsonClient {
  request<T>(
    path: string,
    decode: (value: unknown) => T,
    options?: JsonRequestOptions,
  ): Promise<Result<ApiResponse<T>, ApiError>>
}
