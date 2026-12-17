import { afterEach, describe, expect, it, vi } from 'vitest'
import { activeTab, testRuntime } from '@/test/fixtures/runtime'
import { createResponseRepository } from '@/features/responses/application/response-repository'
import { serializeSnapshot } from '@/features/workspace/persistence/serialize'
import { decodeSnapshot } from '@/features/workspace/persistence/migrations'
const drain = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}
afterEach(() => vi.useRealTimers())
describe('native execution pipeline', () => {
  it('rejects unresolved tokens before fetch or latency history', async () => {
    const fetcher = vi.fn<typeof fetch>()
    const runtime = testRuntime({ outboundFetch: fetcher })
    const tab = activeTab(runtime)
    tab.getState().setUrl('/{{missing}}')
    expect(runtime.send(tab.getState().id)).toBeNull()
    await drain()
    expect(fetcher).not.toHaveBeenCalled()
    expect(tab.getState().history).toEqual([])
    expect(tab.getState().diagnostics[0]?.code).toBe('unresolved-token')
  })
  it('isolates management auth, captures HTTP 500 bodies, and releases scheduler resources', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{"error":"fixture"}', {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const runtime = testRuntime({ outboundFetch: fetcher })
    runtime.auth.setToken('management-secret')
    const tab = activeTab(runtime)
    tab.getState().setUrl('https://example.test/echo')
    const run = runtime.send(tab.getState().id)!
    await drain()
    const init = fetcher.mock.calls[0]?.[1]
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
    expect(init).toMatchObject({ credentials: 'omit', mode: 'cors', referrerPolicy: 'no-referrer' })
    expect(runtime.responses.get(run)).toMatchObject({
      status: 500,
      complete: true,
      preview: '{"error":"fixture"}',
    })
    expect(tab.getState().history[0]).toMatchObject({ outcome: 'http', status: 500 })
    expect(runtime.executions.counts()).toEqual({ running: 0, queued: 0, owned: 0 })
  })
  it.each(['cancel', 'timeout', 'close'] as const)(
    'cleans a stalled stream on %s and retains only labelled partial bytes',
    async (action) => {
      vi.useFakeTimers()
      const cancelled = vi.fn()
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('partial'))
        },
        cancel: cancelled,
      })
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream))
      const runtime = testRuntime({ outboundFetch: fetcher })
      const tab = activeTab(runtime)
      tab.getState().setUrl('/stream')
      tab.getState().setTimeoutMs(50)
      const run = runtime.send(tab.getState().id)!
      await drain()
      if (action === 'timeout') await vi.advanceTimersByTimeAsync(51)
      else if (action === 'close') runtime.closeTab(tab.getState().id)
      else runtime.executions.cancel(tab.getState().id)
      await drain()
      expect(cancelled).toHaveBeenCalledOnce()
      expect(stream.locked).toBe(false)
      expect(runtime.executions.counts()).toEqual({ running: 0, queued: 0, owned: 0 })
      expect(vi.getTimerCount()).toBe(0)
      if (action === 'close') expect(runtime.responses.bytes()).toBe(0)
      else {
        expect(runtime.responses.get(run)).toMatchObject({
          preview: 'partial',
          complete: false,
          failure: expect.any(String),
        })
        expect(tab.getState().history[0]?.outcome).toBe(
          action === 'timeout' ? 'timeout' : 'cancelled',
        )
      }
    },
  )
  it('keeps compiled queued scopes immutable and later sends use new values', async () => {
    const release: ((response: Response) => void)[] = []
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(() => new Promise((resolve) => release.push(resolve)))
    const runtime = testRuntime({ outboundFetch: fetcher })
    let last = activeTab(runtime)
    for (let i = 0; i < 5; i++) {
      if (i) runtime.createTab()
      last = activeTab(runtime)
      last.getState().setUrl('{{base_url}}/old')
      runtime.send(last.getState().id)
    }
    await drain()
    expect(fetcher).toHaveBeenCalledTimes(4)
    runtime.environmentStore.setState({
      revision: 1,
      environments: [
        {
          id: 'local',
          name: 'Local',
          variables: [{ name: 'base_url', value: 'https://new.example' }],
        },
      ],
    })
    last.getState().setUrl('{{base_url}}/edited')
    release[0]!(new Response('first'))
    await drain()
    expect(fetcher.mock.calls[4]?.[0]).toBe('http://127.0.0.0/old')
    for (const resolve of release.slice(1)) resolve(new Response('done'))
    await drain()
    runtime.send(last.getState().id)
    await drain()
    expect(fetcher.mock.calls[5]?.[0]).toBe('https://new.example/edited')
    release[5]!(new Response('done'))
    await drain()
  })
  it('enforces decoded body limits and retains the valid prefix without leaking a reader', async () => {
    const cancel = vi.fn()
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(5))
        c.enqueue(new Uint8Array(10 * 1024 * 1024))
      },
      cancel,
    })
    const runtime = testRuntime({
      outboundFetch: vi.fn<typeof fetch>().mockResolvedValue(new Response(stream)),
    })
    const tab = activeTab(runtime)
    tab.getState().setUrl('/large')
    const run = runtime.send(tab.getState().id)!
    await drain()
    expect(tab.getState().execution).toMatchObject({ phase: 'failed', category: 'body-limit' })
    expect(runtime.responses.get(run)).toMatchObject({ bytes: 5, complete: false })
    expect(cancel).toHaveBeenCalledOnce()
    expect(stream.locked).toBe(false)
  })
  it('evicts completed bodies within a global budget and releases all bodies on clear', () => {
    const repo = createResponseRepository(8)
    repo.begin('a', 'a', new Response())
    repo.append('a', new Uint8Array(6))
    repo.finish('a')
    repo.begin('b', 'b', new Response())
    repo.append('b', new Uint8Array(6))
    expect(repo.get('a')).toBeNull()
    expect(repo.bytes()).toBe(6)
    repo.begin('c', 'c', new Response())
    expect(() => repo.append('c', new Uint8Array(6))).toThrow(/budget/)
    repo.clear()
    expect(repo.bytes()).toBe(0)
  })
  it('persists v2 non-secret scopes, strips secrets, and accepts v1 drafts', () => {
    const runtime = testRuntime()
    runtime.environmentStore.setState({
      globals: [
        { name: 'secret', value: 'private', secret: true },
        { name: 'public', value: 'kept' },
      ],
    })
    const encoded = serializeSnapshot(
      runtime.workspaceStore.getState(),
      runtime.tabStores,
      runtime.environmentStore.getState(),
    )
    expect(encoded).not.toContain('private')
    const restored = decodeSnapshot(encoded)
    expect(restored.version).toBe(2)
    if (restored.version === 2)
      expect(restored.catalog.globals[0]).toMatchObject({ value: '', enabled: false })
    expect(
      decodeSnapshot(serializeSnapshot(runtime.workspaceStore.getState(), runtime.tabStores))
        .version,
    ).toBe(1)
  })
})
