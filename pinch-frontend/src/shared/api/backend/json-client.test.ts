import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseConfig } from '@/shared/config/env'
import { limits } from '@/shared/config/limits'
import { workspacePageFixture } from '@/test/fixtures/workspaces'
import type { FetchImplementation } from '../contracts'
import { createFetchTransport } from '../fetch-transport'
import { createTokenAuth } from './auth'
import { createJsonClient } from './json-client'
import { createWorkspaceApi } from './workspaces'

function setup() {
  const config = parseConfig('http://127.0.0/api/v1/')
  if (!config.ok) throw new Error(config.error)
  const fetcher = vi.fn<FetchImplementation>()
  const auth = createTokenAuth()
  const client = createJsonClient(config.value, auth, createFetchTransport(fetcher))
  return { fetcher, auth, client, api: createWorkspaceApi(client) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Laravel JSON/auth adapter', () => {
  it('consumes the verified workspace contract with credentialed API requests', async () => {
    const { fetcher, auth, api } = setup()
    auth.setToken('test-only-token')
    fetcher.mockResolvedValue(
      new Response(JSON.stringify(workspacePageFixture), { headers: { ETag: '"1"' } }),
    )
    const result = await api.list()
    expect(result).toMatchObject({
      ok: true,
      value: {
        data: { items: [{ name: 'Sandbox', lockVersion: 1 }], nextCursor: null },
        etag: '"1"',
      },
    })
    const call = fetcher.mock.calls[0]
    expect(String(call?.[0])).toBe('http://127.0.0.0/api/v1/workspaces?per_page=100')
    expect(call?.[1]).toMatchObject({ credentials: 'include', redirect: 'error', method: 'GET' })
    expect(new Headers(call?.[1]?.headers).get('Authorization')).toBe('Bearer test-only-token')
    auth.clear()
    expect(auth.getToken()).toBeNull()
  })

  it('does not send authorization by default', async () => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValue(new Response(JSON.stringify(workspacePageFixture)))
    await api.list()
    expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).has('Authorization')).toBe(false)
  })

  it('adds the decoded CSRF cookie to credentialed mutations', async () => {
    document.cookie = 'XSRF-TOKEN=abc%2Bsecure%3D; path=/'
    const { fetcher, client } = setup()
    fetcher.mockResolvedValue(new Response(JSON.stringify({ data: { revision: 1 } })))
    await client.request('studio/snapshot', (value) => value, {
      method: 'PUT',
      body: { snapshot: {} },
    })
    const init = fetcher.mock.calls[0]?.[1]
    expect(init?.credentials).toBe('include')
    expect(new Headers(init?.headers).get('X-XSRF-TOKEN')).toBe('abc+secure=')
    document.cookie = 'XSRF-TOKEN=; max-age=0; path=/'
  })

  it.each([
    'https://elsewhere.test/api/v1/workspaces',
    '//elsewhere.test/workspaces',
    '../private',
    '/other',
  ])('never sends backend credentials outside the configured API boundary: %s', async (path) => {
    const { fetcher, auth, client } = setup()
    auth.setToken('test-only-token')
    expect(await client.request(path, (value) => value)).toMatchObject({
      ok: false,
      error: { kind: 'configuration' },
    })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('retains HTTP status and problem details for unauthenticated responses', async () => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValue(
      new Response(
        JSON.stringify({
          type: 'about:blank',
          title: 'Unauthorized',
          status: 401,
          detail: 'A valid bearer token is required.',
          trace_id: 'fixture-trace',
        }),
        { status: 401 },
      ),
    )
    expect(await api.list()).toMatchObject({
      ok: false,
      error: { kind: 'http', status: 401, problem: { traceId: 'fixture-trace' } },
    })
  })

  it('preserves an HTTP error even if its body is HTML', async () => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValue(new Response('<h1>Bad gateway</h1>', { status: 502 }))
    expect(await api.list()).toMatchObject({
      ok: false,
      error: { kind: 'http', status: 502, problem: null },
    })
  })

  it.each(['{broken', '{"data":[{"id":5}],"meta":{"next_cursor":null}}'])(
    'rejects malformed or contract-incompatible JSON',
    async (body) => {
      const { fetcher, api } = setup()
      fetcher.mockResolvedValue(new Response(body))
      expect(await api.list()).toMatchObject({ ok: false, error: { kind: 'invalid-response' } })
    },
  )

  it('returns a network outcome without leaking underlying exception details', async () => {
    const { fetcher, api } = setup()
    fetcher.mockRejectedValue(new TypeError('secret diagnostic'))
    const result = await api.list()
    expect(result).toMatchObject({ ok: false, error: { kind: 'network' } })
    expect(JSON.stringify(result)).not.toContain('secret diagnostic')
  })

  it('does not dispatch a request with an already aborted signal', async () => {
    const { fetcher, api } = setup()
    const controller = new AbortController()
    controller.abort()
    expect(await api.list(controller.signal)).toMatchObject({
      ok: false,
      error: { kind: 'aborted' },
    })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('keeps timeout active through body consumption and releases the timer', async () => {
    vi.useFakeTimers()
    const { fetcher, client } = setup()
    const cancel = vi.fn()
    fetcher.mockResolvedValue(new Response(new ReadableStream({ cancel })))
    const pending = client.request('workspaces', (value) => value, { timeoutMs: 20 })
    await vi.advanceTimersByTimeAsync(21)
    expect(await pending).toMatchObject({ ok: false, error: { kind: 'timeout' } })
    expect(cancel).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('bounds response bytes even with no Content-Length', async () => {
    const { fetcher, api } = setup()
    fetcher.mockResolvedValue(new Response('x'.repeat(limits.apiResponseBytes + 1)))
    expect(await api.list()).toMatchObject({ ok: false, error: { kind: 'limit-exceeded' } })
  })

  it('rejects header injection in a bearer token', () => {
    const { auth } = setup()
    expect(() => auth.setToken('token\r\nInjected: value')).toThrow()
    expect(auth.getToken()).toBeNull()
  })
})
