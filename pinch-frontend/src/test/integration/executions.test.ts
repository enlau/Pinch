import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ExecutionResult,
  ExecutionSnapshot,
  RequestExecutor,
} from '@/features/workspace/application/execution-scheduler'
import { testRuntime, activeTab } from '@/test/fixtures/runtime'
function deferredExecutor() {
  const calls: {
    snapshot: ExecutionSnapshot
    signal: AbortSignal
    progress(bytes: number): void
    resolve(value: ExecutionResult): void
  }[] = []
  const executor: RequestExecutor = (snapshot, context) =>
    new Promise((resolve) => {
      calls.push({ snapshot, signal: context.signal, progress: context.onProgress, resolve })
    })
  return { calls, executor }
}
async function drain() {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
describe('injected execution lifecycle', () => {
  it('captures an immutable draft and directs A’s result to A while B is active', async () => {
    const runtime = testRuntime(),
      a = activeTab(runtime),
      deferred = deferredExecutor()
    a.getState().setUrl('/before')
    runtime.executions.execute(a.getState().id, deferred.executor)
    a.getState().setUrl('/after')
    runtime.createTab()
    const b = activeTab(runtime)
    await drain()
    expect(deferred.calls[0]?.snapshot.draft.url).toBe('/before')
    deferred.calls[0]!.resolve({ status: 200, decodedBodyBytes: 20 })
    await drain()
    expect(a.getState().history[0]).toMatchObject({ status: 200, draftRevision: 1 })
    expect(b.getState().execution.phase).toBe('idle')
    expect(b.getState().history).toEqual([])
  })
  it('supersedes old runs and fences late progress, completion, and final cleanup', async () => {
    const runtime = testRuntime(),
      a = activeTab(runtime),
      deferred = deferredExecutor()
    runtime.executions.execute(a.getState().id, deferred.executor)
    await drain()
    const latest = runtime.executions.execute(a.getState().id, deferred.executor)
    await drain()
    expect(deferred.calls[0]?.signal.aborted).toBe(true)
    deferred.calls[0]!.progress(99)
    deferred.calls[0]!.resolve({ status: 201, decodedBodyBytes: 99 })
    await drain()
    expect(a.getState().execution).toMatchObject({ runId: latest, phase: 'sending' })
    deferred.calls[1]!.resolve({ status: 202, decodedBodyBytes: 1 })
    await drain()
    expect(a.getState().history.map((h) => h.outcome)).toEqual(['cancelled', 'http'])
    expect(a.getState().lastResponseRef).toBe(latest)
    expect(runtime.executions.counts()).toEqual({ running: 0, queued: 0, owned: 0 })
  })
  it('never resurrects a closed tab', async () => {
    const runtime = testRuntime(),
      a = activeTab(runtime),
      deferred = deferredExecutor()
    runtime.executions.execute(a.getState().id, deferred.executor)
    await drain()
    runtime.closeTab(a.getState().id)
    expect(deferred.calls[0]?.signal.aborted).toBe(true)
    deferred.calls[0]!.progress(3)
    deferred.calls[0]!.resolve({ status: 200, decodedBodyBytes: 3 })
    await drain()
    expect(runtime.tabStores.size).toBe(0)
    expect(runtime.workspaceStore.getState().activeTabId).toBeNull()
    expect(runtime.executions.counts().owned).toBe(0)
  })
  it('caps concurrency at four and starts a queued timeout only at dispatch', async () => {
    const runtime = testRuntime(),
      deferred = deferredExecutor()
    const ids = [
      activeTab(runtime).getState().id,
      runtime.createTab()!,
      runtime.createTab()!,
      runtime.createTab()!,
      runtime.createTab()!,
    ]
    runtime.tabStores.get(ids[4]!)!.getState().setTimeoutMs(50)
    for (const id of ids) runtime.executions.execute(id, deferred.executor)
    await drain()
    expect(deferred.calls).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(100)
    expect(runtime.tabStores.get(ids[4]!)!.getState().execution.phase).toBe('queued')
    deferred.calls[0]!.resolve({ status: 200, decodedBodyBytes: 0 })
    await drain()
    expect(deferred.calls).toHaveLength(5)
    await vi.advanceTimersByTimeAsync(51)
    expect(runtime.tabStores.get(ids[4]!)!.getState().execution).toMatchObject({
      phase: 'failed',
      category: 'timeout',
    })
    expect(deferred.calls[4]?.signal.aborted).toBe(true)
    runtime.executions.cancelAll()
    for (const call of deferred.calls.slice(1)) call.resolve({ status: 200, decodedBodyBytes: 0 })
    await drain()
    expect(runtime.executions.counts()).toEqual({ running: 0, queued: 0, owned: 0 })
  })
  it('can cancel a queued request without ever invoking its executor', async () => {
    const runtime = testRuntime(),
      deferred = deferredExecutor()
    for (let i = 0; i < 5; i++) {
      if (i) runtime.createTab()
      runtime.executions.execute(activeTab(runtime).getState().id, deferred.executor)
    }
    const last = activeTab(runtime)
    runtime.executions.cancel(last.getState().id)
    await drain()
    expect(deferred.calls).toHaveLength(4)
    expect(last.getState().history).toHaveLength(1)
    runtime.executions.cancelAll()
    for (const call of deferred.calls) call.resolve({ status: 200, decodedBodyBytes: 0 })
    await drain()
    expect(deferred.calls).toHaveLength(4)
  })
})

it('captures the environment catalog before later edits', async () => {
  const runtime = testRuntime(),
    deferred = deferredExecutor()
  runtime.executions.execute(activeTab(runtime).getState().id, deferred.executor)
  runtime.environmentStore.setState({ revision: 2, environments: [] })
  await drain()
  expect(deferred.calls[0]?.snapshot.environmentCatalog.environments).toHaveLength(1)
  expect(deferred.calls[0]?.snapshot.environmentRevision).toBe(0)
  deferred.calls[0]!.resolve({ status: 200, decodedBodyBytes: 0 })
  await drain()
})
