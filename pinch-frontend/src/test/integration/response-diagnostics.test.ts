import { afterEach, describe, expect, it, vi } from 'vitest'
import { TreeIndex, escapePointer } from '@/features/responses/workers/tree-index'
import { performanceProfile } from '@/features/responses/model/performance-profile'
import { emptyMetrics, type RunSummary } from '@/features/responses/model/types'
import {
  createJsonInspector,
  type WorkerPort,
} from '@/features/responses/application/json-inspector'
import type { JsonRequest, JsonReply } from '@/features/responses/model/json-protocol'
import { createResponseRepository } from '@/features/responses/application/response-repository'
import { activeTab, testRuntime } from '@/test/fixtures/runtime'
const drain = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
describe('lazy JSON tree index', () => {
  it('virtualizes 10000 rows and uses escaped stable pointers including empty/prototype keys', () => {
    const index = new TreeIndex(JSON.parse('{"a/b":{"~":{"":true}},"__proto__":null,"items":[]}'))
    expect(escapePointer('a/~')).toBe('a~1~0')
    expect(index.page(0).map((r) => r.pointer)).toEqual(['', '/a~1b', '/__proto__', '/items'])
    index.command({ type: 'toggle', pointer: '/a~1b' })
    index.command({ type: 'toggle', pointer: '/a~1b/~0' })
    expect(index.page(0).find((r) => r.pointer === '/a~1b/~0/')?.preview).toBe('true')
    const large = new TreeIndex(Array.from({ length: 10_000 }, (_, i) => ({ id: i })))
    expect(large.total).toBe(10_001)
    expect(large.page(9000)).toHaveLength(32)
    expect(large.page(9000)[0]?.pointer).toBe('/8999')
    large.command({ type: 'toggle', pointer: '/8999' })
    expect(large.page(9000, 2).map((r) => r.pointer)).toEqual(['/8999', '/8999/id'])
    large.command({ type: 'toggle', pointer: '/8999' })
    expect(large.total).toBe(10_001)
  })
  it.each([null, true, 3, '😀', {}, []])(
    'handles JSON primitives and empty containers: %j',
    (value) => {
      const tree = new TreeIndex(value)
      expect(tree.total).toBe(1)
      expect(tree.page(0)[0]?.expandable).toBe(false)
    },
  )
  it('supports keyboard parent/child traversal, boundaries and type-ahead', () => {
    const tree = new TreeIndex({ child: { leaf: 1 }, zebra: 2 })
    expect(tree.command({ type: 'key', index: 1, key: 'ArrowRight' }).focus).toBe(1)
    expect(tree.command({ type: 'key', index: 1, key: 'ArrowRight' }).focus).toBe(2)
    expect(tree.command({ type: 'key', index: 2, key: 'ArrowLeft' }).focus).toBe(1)
    expect(tree.command({ type: 'key', index: 0, key: 'z' }).focus).toBe(3)
    expect(tree.command({ type: 'key', index: 0, key: 'End' }).focus).toBe(3)
    tree.command({ type: 'key', index: 1, key: 'ArrowLeft' })
    expect(tree.total).toBe(3)
    expect(tree.command({ type: 'key', index: 0, key: 'ArrowUp' }).focus).toBe(0)
  })
  it('bounds deep expansions without walking or mounting the entire graph', () => {
    let value: unknown = 0
    for (let i = 0; i < 100; i++) value = { child: value }
    const tree = new TreeIndex(value)
    for (let i = 1; i <= 70; i++) tree.command({ type: 'toggle', pointer: '/child'.repeat(i) })
    expect(tree.notice).toContain('64 levels')
    expect(tree.total).toBeLessThanOrEqual(65)
  })
})
function run(id: number, network: number, patch: Partial<RunSummary> = {}): RunSummary {
  return {
    runId: String(id),
    draftRevision: 1,
    startedAt: new Date(0).toISOString(),
    outcome: 'http',
    status: 200,
    totalMs: network,
    queueMs: 1000,
    decodedBodyBytes: 1,
    metrics: { ...emptyMetrics(), networkMs: network },
    profileKey: 'group',
    displayUrl: '/safe',
    method: 'GET',
    environmentId: 'local',
    environmentRevision: 1,
    ...patch,
  }
}
it('calculates median and nearest-rank p95 only for matching completed HTTP runs', () => {
  const runs = Array.from({ length: 20 }, (_, i) => run(i, i + 1))
  runs.push(
    run(100, 9999, { outcome: 'timeout' }),
    run(101, 9999, { profileKey: 'other' }),
    run(102, 9999, { outcome: 'cancelled' }),
  )
  const profile = performanceProfile(runs, 'group', '2xx')
  expect(profile).toMatchObject({ count: 20, median: 10.5, p95: 19 })
  expect(profile.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(20)
  expect(performanceProfile(runs, 'group', '5xx')).toMatchObject({
    count: 0,
    median: null,
    p95: null,
  })
  expect(performanceProfile([run(1, 2), run(2, 10), run(3, 5)], 'group', 'http').median).toBe(5)
})
function mockWorkers() {
  const workers: (WorkerPort & {
    messages: JsonRequest[]
    terminate: ReturnType<typeof vi.fn<() => void>>
  })[] = []
  const factory = () => {
    const worker: (typeof workers)[number] = {
      onmessage: null,
      onerror: null,
      messages: [],
      terminate: vi.fn(),
      postMessage(message) {
        this.messages.push(message)
      },
    }
    workers.push(worker)
    return worker
  }
  const reply = (worker: (typeof workers)[number], patch: Partial<JsonReply> = {}) => {
    const request = worker.messages.at(-1)!
    worker.onmessage?.({
      data: {
        runId: request.runId,
        jobId: request.jobId,
        requestId: request.requestId,
        rows: [],
        total: 1,
        start: 0,
        focus: null,
        metrics: { decodeMs: 1, parseMs: 2, indexMs: 3 },
        error: null,
        notice: null,
        ...patch,
      },
    } as MessageEvent<JsonReply>)
  }
  return { workers, factory, reply }
}
it('fences worker run/job/request IDs and terminates on eviction, cancellation and timeout', () => {
  vi.useFakeTimers()
  const mock = mockWorkers(),
    onMetrics = vi.fn(),
    inspector = createJsonInspector(onMetrics, mock.factory)
  inspector.open('a', new Blob(['{}']))
  const first = mock.workers[0]!
  mock.reply(first, { jobId: 'stale' })
  expect(onMetrics).not.toHaveBeenCalled()
  mock.reply(first)
  expect(onMetrics).toHaveBeenCalledOnce()
  inspector.get('a')!.request({ type: 'page', start: 0 })
  mock.reply(first, { requestId: 0 })
  expect(inspector.get('a')!.store.getState().busy).toBe(true)
  mock.reply(first)
  inspector.open('b', new Blob(['{}']))
  inspector.open('c', new Blob(['{}']))
  expect(first.terminate).toHaveBeenCalledOnce()
  expect(inspector.get('a')).toBeNull()
  vi.advanceTimersByTime(15_001)
  expect(inspector.get('b')!.store.getState().phase).toBe('error')
  inspector.clear()
  expect(inspector.counts().jobs).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})
it('keeps Unicode chunks intact, labels binary bodies, uses LRU and revokes URLs on removal', () => {
  vi.useFakeTimers()
  const revoke = vi.fn()
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:fixture')
      static revokeObjectURL = revoke
    },
  )
  const evicted = vi.fn(),
    repo = createResponseRepository(12, evicted)
  const bytes = new TextEncoder().encode('😀é')
  repo.begin('a', 'a', new Response('', { headers: { 'Content-Type': 'text/plain' } }))
  repo.append('a', bytes.slice(0, 2))
  repo.append('a', bytes.slice(2))
  repo.finish('a')
  expect(repo.get('a')?.preview).toBe('😀é')
  repo.begin(
    'b',
    'b',
    new Response('', { headers: { 'Content-Type': 'application/octet-stream' } }),
  )
  repo.append('b', new Uint8Array(6))
  repo.finish('b')
  expect(repo.get('b')).toMatchObject({ textual: false, preview: '' })
  repo.touch('a')
  repo.begin('c', 'c', new Response())
  repo.append('c', new Uint8Array(6))
  repo.finish('c')
  expect(repo.get('b')).toBeNull()
  expect(repo.get('a')).not.toBeNull()
  repo.createDownloadUrl('a')
  expect(repo.counts().objectUrls).toBe(1)
  repo.deleteTab('a')
  expect(revoke).toHaveBeenCalledWith('blob:fixture')
  expect(evicted).toHaveBeenCalledWith('a')
  repo.clear()
  expect(repo.counts()).toMatchObject({ entries: 0, bytes: 0, objectUrls: 0 })
  expect(vi.getTimerCount()).toBe(0)
})
it('records distinct compile/queue/header/body milestones and releases complete tab resources', async () => {
  const mock = mockWorkers()
  const runtime = testRuntime({
    outboundFetch: vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } }),
      ),
    workerFactory: mock.factory,
  })
  const tab = activeTab(runtime)
  tab.getState().setUrl('/metrics')
  const ref = runtime.send(tab.getState().id)!
  await drain()
  const summary = tab.getState().history[0]!
  expect(summary.metrics.compileMs).toBeGreaterThanOrEqual(0)
  expect(summary.metrics.headersMs).toBeGreaterThanOrEqual(0)
  expect(summary.metrics.bodyMs).toBeGreaterThanOrEqual(0)
  expect(summary.metrics.networkMs).toBeCloseTo(
    summary.metrics.headersMs! + summary.metrics.bodyMs!,
    6,
  )
  expect(summary.metrics.parseMs).toBeNull()
  runtime.inspector.open(ref, runtime.responses.download(ref)!)
  mock.reply(mock.workers[0]!)
  expect(tab.getState().history[0]?.metrics.parseMs).toBe(2)
  runtime.closeTab(tab.getState().id)
  await drain()
  expect(mock.workers[0]!.terminate).toHaveBeenCalledOnce()
  expect(runtime.inspector.counts().jobs).toBe(0)
  expect(runtime.responses.bytes()).toBe(0)
  expect(runtime.files.size()).toBe(0)
  expect(runtime.executions.counts()).toEqual({ owned: 0, running: 0, queued: 0 })
})

it('four unknown-length streams respect the shared budget and close with no retained resources', async () => {
  const controllers: ReadableStreamDefaultController<Uint8Array>[] = []
  const fetcher = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controllers.push(controller)
          },
        }),
      ),
  )
  const runtime = testRuntime({ outboundFetch: fetcher })
  const ids: string[] = []
  for (let i = 0; i < 4; i++) {
    if (i) runtime.createTab()
    const tab = activeTab(runtime)
    ids.push(tab.getState().id)
    tab.getState().setUrl('/unknown-length')
    runtime.send(tab.getState().id)
  }
  await drain()
  expect(runtime.executions.counts().running).toBe(4)
  for (const controller of controllers) controller.enqueue(new Uint8Array(8 * 1024 * 1024))
  await drain()
  expect(runtime.responses.bytes()).toBe(32 * 1024 * 1024)
  controllers[0]!.enqueue(new Uint8Array(1))
  await drain()
  expect(runtime.tabStores.get(ids[0]!)!.getState().execution).toMatchObject({
    phase: 'failed',
    category: 'body-limit',
  })
  expect(runtime.responses.bytes()).toBeLessThanOrEqual(32 * 1024 * 1024)
  for (const id of ids) runtime.closeTab(id)
  await drain()
  expect(runtime.responses.counts()).toMatchObject({ bytes: 0, entries: 0, objectUrls: 0 })
  expect(runtime.executions.counts()).toEqual({ running: 0, queued: 0, owned: 0 })
})

it('a superseding Send terminates the previous worker before it can update history', async () => {
  const mock = mockWorkers()
  const runtime = testRuntime({
    workerFactory: mock.factory,
    outboundFetch: vi.fn<typeof fetch>().mockImplementation(async () => new Response('{}')),
  })
  const tab = activeTab(runtime)
  tab.getState().setUrl('/json')
  const first = runtime.send(tab.getState().id)!
  await drain()
  runtime.inspector.open(first, runtime.responses.download(first)!)
  const staleCallback = mock.workers[0]!.onmessage!
  const request = mock.workers[0]!.messages[0]!
  runtime.send(tab.getState().id)
  staleCallback(
    new MessageEvent<JsonReply>('message', {
      data: {
        runId: request.runId,
        jobId: request.jobId,
        requestId: request.requestId,
        rows: [],
        total: 0,
        start: 0,
        focus: null,
        error: null,
        notice: null,
        metrics: { decodeMs: 999, parseMs: 999, indexMs: 999 },
      },
    }),
  )
  await drain()
  expect(mock.workers[0]!.terminate).toHaveBeenCalledOnce()
  expect(tab.getState().history[0]!.metrics.parseMs).toBeNull()
  runtime.closeTab(tab.getState().id)
})
