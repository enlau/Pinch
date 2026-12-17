import { BodyLimitError } from '@/shared/lib/body-limit-error'
import type { EnvironmentCatalog } from '@/features/variables/model/environment-store'
import type { TabStore } from '@/features/tabs/model/create-tab-store'
import type { RequestDraft } from '@/features/requests/model/request'
import { emptyMetrics, type TimingMetrics, type RunSummary } from '@/features/responses/model/types'
export interface ExecutionSnapshot {
  tabId: string
  runId: string
  draft: RequestDraft
  environmentRevision: number
  environmentCatalog: EnvironmentCatalog
  compileMs?: number
  resolvedUrl?: string
  displayUrl?: string
}
export interface ExecutionResult {
  status: number
  decodedBodyBytes: number
}
export type RequestExecutor = (
  snapshot: ExecutionSnapshot,
  context: {
    signal: AbortSignal
    onProgress(bytes: number): void
    onMilestone?(phase: 'fetch' | 'headers' | 'body', at: number): void
  },
) => Promise<ExecutionResult>
interface Job {
  snapshot: ExecutionSnapshot
  controller: AbortController
  executor: RequestExecutor
  queuedAt: number
  startedAt: number | null
  wallTime: string
  timer?: ReturnType<typeof setTimeout>
  bytes: number
  publishedAt: number
  fetchAt: number | null
  headersAt: number | null
  bodyAt: number | null
  endedAt: number | null
  finalized: boolean
}
export function createExecutionScheduler(
  stores: ReadonlyMap<string, TabStore>,
  environmentCatalog: () => EnvironmentCatalog,
  onRelease: () => void,
  concurrency = 4,
  onHttpComplete?: (snapshot: ExecutionSnapshot) => void,
) {
  const owners = new Map<string, Job>()
  const pending: Job[] = []
  const running = new Set<Job>()
  const owns = (job: Job) =>
    owners.get(job.snapshot.tabId) === job && stores.has(job.snapshot.tabId)
  function metrics(job: Job): TimingMetrics {
    return {
      ...emptyMetrics(),
      compileMs: job.snapshot.compileMs ?? null,
      queueMs: (job.startedAt ?? job.endedAt ?? performance.now()) - job.queuedAt,
      headersMs:
        job.headersAt !== null && job.fetchAt !== null ? job.headersAt - job.fetchAt : null,
      bodyMs: job.bodyAt !== null && job.headersAt !== null ? job.bodyAt - job.headersAt : null,
      networkMs:
        job.fetchAt !== null
          ? (job.bodyAt ?? job.endedAt ?? performance.now()) - job.fetchAt
          : null,
    }
  }
  function publishTiming(job: Job) {
    stores.get(job.snapshot.tabId)?.setState({
      liveTiming: { runId: job.snapshot.runId, fetchAt: job.fetchAt, metrics: metrics(job) },
    })
  }
  function finish(job: Job, outcome: RunSummary['outcome'], status: number | null = null) {
    if (job.finalized) return
    job.endedAt = performance.now()
    job.finalized = true
    clearTimeout(job.timer)
    if (!owns(job)) return
    const summary: RunSummary = {
      runId: job.snapshot.runId,
      draftRevision: job.snapshot.draft.revision,
      startedAt: job.wallTime,
      outcome,
      status,
      queueMs: (job.startedAt ?? job.endedAt ?? performance.now()) - job.queuedAt,
      totalMs: metrics(job).networkMs,
      decodedBodyBytes: job.bytes,
      metrics: metrics(job),
      profileKey: JSON.stringify([
        job.snapshot.draft.method,
        job.snapshot.resolvedUrl ?? job.snapshot.draft.url,
        job.snapshot.draft.environmentId,
        job.snapshot.environmentRevision,
      ]),
      displayUrl: job.snapshot.displayUrl ?? '(injected executor)',
      method: job.snapshot.draft.method,
      environmentRevision: job.snapshot.environmentRevision,
      environmentId: job.snapshot.draft.environmentId,
    }
    publishTiming(job)
    stores.get(job.snapshot.tabId)?.setState((s) => ({
      history: [...s.history, summary].slice(-50),
      ...(outcome === 'http' ? { lastResponseRef: job.snapshot.runId } : {}),
    }))
  }
  function cancel(tabId: string, reason: 'user' | 'superseded' = 'user') {
    const job = owners.get(tabId)
    if (!job) return
    finish(job, 'cancelled')
    stores
      .get(tabId)
      ?.setState({ execution: { phase: 'cancelled', runId: job.snapshot.runId, reason } })
    owners.delete(tabId)
    const index = pending.indexOf(job)
    if (index >= 0) pending.splice(index, 1)
    job.controller.abort()
    onRelease()
  }
  function pump() {
    while (running.size < concurrency && pending.length) {
      const job = pending.shift()
      if (!job || !owns(job)) continue
      running.add(job)
      job.startedAt = performance.now()
      job.wallTime = new Date().toISOString()
      stores
        .get(job.snapshot.tabId)
        ?.setState({ execution: { phase: 'sending', runId: job.snapshot.runId } })
      publishTiming(job)
      job.timer = setTimeout(() => {
        if (!owns(job) || job.finalized) return
        finish(job, 'timeout')
        stores.get(job.snapshot.tabId)?.setState({
          execution: { phase: 'failed', runId: job.snapshot.runId, category: 'timeout' },
        })
        owners.delete(job.snapshot.tabId)
        job.controller.abort()
      }, job.snapshot.draft.timeoutMs)
      void Promise.resolve()
        .then(() => {
          job.controller.signal.throwIfAborted()
          // Executor receives its own snapshot so even a faulty adapter cannot mutate ownership/history.
          return job.executor(structuredClone(job.snapshot), {
            signal: job.controller.signal,
            onMilestone(phase, at) {
              if (!owns(job) || job.finalized || !Number.isFinite(at)) return
              if (phase === 'fetch') job.fetchAt = at
              if (phase === 'headers') job.headersAt = at
              if (phase === 'body') job.bodyAt = at
              publishTiming(job)
            },
            onProgress(bytes) {
              if (owns(job) && !job.finalized && Number.isFinite(bytes) && bytes >= job.bytes) {
                job.bytes = bytes
                if (performance.now() - job.publishedAt < 80) return
                job.publishedAt = performance.now()
                stores.get(job.snapshot.tabId)?.setState({
                  execution: {
                    phase: 'receiving',
                    runId: job.snapshot.runId,
                    decodedBodyBytes: bytes,
                  },
                })
              }
            },
          })
        })
        .then((result) => {
          if (!owns(job) || job.finalized) return
          job.bytes = result.decodedBodyBytes
          finish(job, 'http', result.status)
          stores
            .get(job.snapshot.tabId)
            ?.setState({ execution: { phase: 'complete', runId: job.snapshot.runId } })
          onHttpComplete?.(job.snapshot)
        })
        .catch((error: unknown) => {
          if (!owns(job) || job.finalized) return
          const category = error instanceof BodyLimitError ? 'body-limit' : 'network-error'
          finish(job, category)
          stores.get(job.snapshot.tabId)?.setState({
            execution: { phase: 'failed', runId: job.snapshot.runId, category },
          })
        })
        .finally(() => {
          clearTimeout(job.timer)
          running.delete(job)
          if (owners.get(job.snapshot.tabId) === job) owners.delete(job.snapshot.tabId)
          onRelease()
          pump()
        })
    }
  }
  return {
    execute(tabId: string, executor: RequestExecutor, captured?: ExecutionSnapshot) {
      const store = stores.get(tabId)
      if (!store) return null
      cancel(tabId, 'superseded')
      const runId = captured?.runId ?? crypto.randomUUID()
      const job: Job = {
        snapshot: captured
          ? structuredClone(captured)
          : {
              tabId,
              runId,
              draft: structuredClone(store.getState().draft),
              environmentRevision: environmentCatalog().revision,
              environmentCatalog: structuredClone(environmentCatalog()),
            },
        executor,
        controller: new AbortController(),
        queuedAt: performance.now(),
        startedAt: null,
        wallTime: new Date().toISOString(),
        bytes: 0,
        publishedAt: -Infinity,
        fetchAt: null,
        headersAt: null,
        bodyAt: null,
        endedAt: null,
        finalized: false,
      }
      owners.set(tabId, job)
      pending.push(job)
      store.setState({ execution: { phase: 'queued', runId } })
      publishTiming(job)
      pump()
      return runId
    },
    cancel,
    cancelAll() {
      for (const id of [...owners.keys()]) cancel(id)
    },
    retainedDrafts: () => [...running, ...pending].map((job) => job.snapshot.draft),
    counts: () => ({ running: running.size, queued: pending.length, owned: owners.size }),
  }
}
