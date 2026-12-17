import { createStore } from 'zustand/vanilla'
import type { JsonReply, JsonRequest, TreeCommand, WorkerMetrics } from '../model/json-protocol'
export interface WorkerPort {
  onmessage: ((event: MessageEvent<JsonReply>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: JsonRequest): void
  terminate(): void
}
export type WorkerFactory = () => WorkerPort
interface InspectorState {
  phase: 'loading' | 'ready' | 'error' | 'disposed'
  selectedIndex: number
  busy: boolean
  reply: JsonReply | null
  error: string | null
}
function createSession(
  runId: string,
  blob: Blob,
  factory: WorkerFactory,
  onMetrics: (runId: string, metrics: WorkerMetrics) => void,
) {
  const store = createStore<InspectorState>(() => ({
    phase: 'loading',
    selectedIndex: 0,
    busy: true,
    reply: null,
    error: null,
  }))
  const jobId = crypto.randomUUID()
  let worker: WorkerPort | null = null
  let requestId = 0
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const stopWorker = () => {
    clearTimeout(timer)
    if (worker) {
      worker.onmessage = null
      worker.onerror = null
      worker.terminate()
      worker = null
    }
  }
  const fail = () => {
    stopWorker()
    store.setState({
      phase: 'error',
      busy: false,
      error:
        'JSON worker is unavailable or exceeded its 15-second budget. The raw body is still available.',
    })
  }
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(fail, 15_000)
  }
  try {
    worker = factory()
    worker.onmessage = ({ data }) => {
      if (disposed || data.runId !== runId || data.jobId !== jobId || data.requestId !== requestId)
        return
      clearTimeout(timer)
      store.setState({
        selectedIndex: data.focus ?? store.getState().selectedIndex,
        phase: data.error ? 'error' : 'ready',
        busy: false,
        reply: data,
        error: data.error,
      })
      onMetrics(runId, data.metrics)
      if (data.error) stopWorker()
    }
    worker.onerror = fail
    arm()
    worker.postMessage({ type: 'init', runId, jobId, requestId, blob })
  } catch {
    fail()
  }
  return {
    store,
    alive: () => worker !== null,
    request(command: TreeCommand) {
      if (!worker || disposed || store.getState().phase !== 'ready') return
      store.setState({ busy: true })
      arm()
      try {
        worker.postMessage({ ...command, runId, jobId, requestId: ++requestId })
      } catch {
        fail()
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      stopWorker()
      store.setState({ phase: 'disposed', busy: false, reply: null })
    },
  }
}
export function createJsonInspector(
  onMetrics: (runId: string, metrics: WorkerMetrics) => void,
  factory: WorkerFactory = () =>
    new Worker(new URL('../workers/json.worker.ts', import.meta.url), { type: 'module' }),
) {
  const sessions = new Map<string, ReturnType<typeof createSession>>()
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  function release(runId: string) {
    sessions.get(runId)?.dispose()
    sessions.delete(runId)
    notify()
  }
  return {
    get: (runId: string) => sessions.get(runId) ?? null,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    open(runId: string, blob: Blob) {
      const cached = sessions.get(runId)
      if (cached) {
        sessions.delete(runId)
        sessions.set(runId, cached)
        return
      }
      if (sessions.size >= 2) {
        const oldest = sessions.keys().next().value
        if (oldest) release(oldest)
      }
      sessions.set(runId, createSession(runId, blob, factory, onMetrics))
      notify()
    },
    release,
    clear() {
      for (const id of [...sessions.keys()]) release(id)
    },
    counts: () => ({
      jobs: sessions.size,
      ready: [...sessions.values()].filter((session) => session.store.getState().phase === 'ready')
        .length,
      workers: [...sessions.values()].filter((session) => session.alive()).length,
      subscribers: listeners.size,
    }),
  }
}
export type JsonInspector = ReturnType<typeof createJsonInspector>
export type JsonSession = NonNullable<ReturnType<JsonInspector['get']>>
