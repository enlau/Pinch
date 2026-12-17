import type { BenchmarkAPI } from './benchmark-contract'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { AppRoutes } from '@/app/router'
import { WorkspaceContext } from '@/features/workspace/ui/workspace-context'
import { createWorkspaceRuntime } from '@/features/workspace/application/workspace-runtime'
import { createTextRow } from '@/features/requests/model/request'
import { parseConfig } from '@/shared/config/env'
import '@/index.css'
const config = parseConfig('http://127.0.0.1:4181/')
if (!config.ok) throw new Error(config.error)
const runtime = createWorkspaceRuntime(config.value)
runtime.attach()
const input: number[] = [],
  switches: number[] = [],
  longTasks: number[] = []
const dispatches: { startMs: number; durationMs: number }[] = []
let measuring = false
let measurementStartedAt = Number.POSITIVE_INFINITY
const observer = new PerformanceObserver((list) => {
  if (measuring)
    for (const entry of list.getEntries())
      if (entry.startTime >= measurementStartedAt) longTasks.push(entry.duration)
})
observer.observe({ type: 'longtask', buffered: false })
for (const eventName of ['input', 'click'])
  document.addEventListener(
    eventName,
    (event) => {
      if (!measuring || !(event.target instanceof Element)) return
      const samples =
        eventName === 'input' &&
        event.target.matches('[aria-label="Request URL"], .url-input input')
          ? input
          : eventName === 'click' && event.target.closest('[role="tab"]')
            ? switches
            : null
      if (!samples) return
      const at = performance.now()
      requestAnimationFrame(() => requestAnimationFrame(() => samples.push(performance.now() - at)))
    },
    true,
  )
function clear() {
  for (const id of [...runtime.workspaceStore.getState().tabIds]) runtime.closeTab(id)
}
const benchmark: BenchmarkAPI = {
  seed(count = 50) {
    clear()
    const first = runtime.createTab()!
    const store = runtime.tabStores.get(first)!
    const fileRef = runtime.files.add(new File(['fixture'], 'fixture.bin'))
    store.setState((s) => ({
      title: 'Reference 1',
      draft: {
        ...s.draft,
        method: 'POST',
        url: 'http://127.0.0.1:4181/json-tree',
        activeBodyKind: 'json',
        headers: Array.from({ length: 30 }, (_, i) => ({
          ...createTextRow(),
          name: `X-Header-${i}`,
          value: `fixture-${i}`,
        })),
        bodyDrafts: {
          ...s.draft.bodyDrafts,
          json: { kind: 'json', text: JSON.stringify({ payload: 'x'.repeat(1_048_562) }) },
          binary: { ...s.draft.bodyDrafts.binary, fileRef, filename: 'fixture.bin' },
        },
      },
    }))
    for (let i = 1; i < count; i++) {
      const id = runtime.duplicateTab(first)!
      runtime.tabStores
        .get(id)!
        .getState()
        .rename(`Reference ${i + 1}`)
    }
    runtime.workspaceStore.getState().activateTab(first)
  },
  runFour() {
    const start = performance.now()
    for (const id of runtime.workspaceStore.getState().tabIds.slice(0, 4)) runtime.send(id)
    if (measuring)
      dispatches.push({
        startMs: start - measurementStartedAt,
        durationMs: performance.now() - start,
      })
  },
  parseFour() {
    for (const id of runtime.workspaceStore.getState().tabIds.slice(0, 4)) {
      const run = runtime.tabStores.get(id)!.getState().lastResponseRef
      const blob = run ? runtime.responses.download(run) : null
      if (run && blob) runtime.inspector.open(run, blob)
    }
  },
  createUrls() {
    for (const store of runtime.tabStores.values()) {
      const runId = store.getState().lastResponseRef
      if (runId) runtime.responses.createDownloadUrl(runId)
    }
  },
  begin() {
    dispatches.length = 0
    input.length = 0
    switches.length = 0
    longTasks.length = 0
    observer.takeRecords()
    measurementStartedAt = performance.now()
    measuring = true
  },
  finish() {
    for (const entry of observer.takeRecords())
      if (entry.startTime >= measurementStartedAt) longTasks.push(entry.duration)
    measuring = false
    return {
      input: [...input],
      switches: [...switches],
      longTasks: [...longTasks],
      dispatches: [...dispatches],
    }
  },
  clear,
  counts() {
    return {
      tabs: runtime.tabStores.size,
      files: runtime.files.size(),
      executions: runtime.executions.counts(),
      responses: runtime.responses.counts(),
      inspector: runtime.inspector.counts(),
    }
  },
  completed() {
    return [...runtime.tabStores.values()].filter(
      (s) => s.getState().execution.phase === 'complete',
    ).length
  },
}
window.pinchBenchmark = benchmark
createRoot(document.getElementById('root')!).render(
  <WorkspaceContext.Provider value={runtime}>
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  </WorkspaceContext.Provider>,
)
