import type { JsonRequest, JsonReply, WorkerMetrics } from '../model/json-protocol'
import { TreeIndex } from './tree-index'
let index: TreeIndex | null = null
let identity: { runId: string; jobId: string } | null = null
const metrics: WorkerMetrics = { decodeMs: null, parseMs: null, indexMs: null }
// Explicit port shape keeps DOM/worker ambient libraries from polluting the application project.
const port = self as unknown as {
  onmessage: ((event: MessageEvent<JsonRequest>) => void) | null
  postMessage(reply: JsonReply): void
}
port.onmessage = (event) => {
  void handle(event.data)
}
async function handle(request: JsonRequest) {
  if (
    request.type !== 'init' &&
    (identity?.jobId !== request.jobId || identity.runId !== request.runId)
  )
    return
  let start = 0,
    focus: number | null = null
  try {
    if (request.type === 'init') {
      identity = { runId: request.runId, jobId: request.jobId }
      if (request.blob.size > 10 * 1024 * 1024) throw new Error('limit')
      const decoding = performance.now()
      const text = await request.blob.text()
      metrics.decodeMs = performance.now() - decoding
      const parsing = performance.now()
      let value: unknown
      try {
        value = JSON.parse(text)
      } finally {
        metrics.parseMs = performance.now() - parsing
      }
      const indexing = performance.now()
      index = new TreeIndex(value)
      metrics.indexMs = performance.now() - indexing
    } else if (index) {
      const indexing = performance.now()
      ;({ start, focus } = index.command(request))
      metrics.indexMs = (metrics.indexMs ?? 0) + performance.now() - indexing
    }
    const indexing = performance.now()
    const rows = index?.page(start) ?? []
    metrics.indexMs = (metrics.indexMs ?? 0) + performance.now() - indexing
    port.postMessage({
      runId: request.runId,
      jobId: request.jobId,
      requestId: request.requestId,
      rows,
      total: index?.total ?? 0,
      start,
      focus,
      metrics: { ...metrics },
      error: null,
      notice: index?.notice ?? null,
    })
  } catch {
    index = null
    port.postMessage({
      runId: request.runId,
      jobId: request.jobId,
      requestId: request.requestId,
      rows: [],
      total: 0,
      start: 0,
      focus: null,
      metrics: { ...metrics },
      error:
        'This body cannot be indexed as JSON within viewer limits. Use the raw view or download the original bytes.',
      notice: null,
    })
  }
}
