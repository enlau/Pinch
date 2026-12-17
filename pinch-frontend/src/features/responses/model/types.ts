export type ExecutionState =
  | { phase: 'idle' }
  | { phase: 'queued' | 'sending' | 'complete'; runId: string }
  | { phase: 'receiving'; runId: string; decodedBodyBytes: number }
  | { phase: 'failed'; runId: string; category: 'network-error' | 'timeout' | 'body-limit' }
  | { phase: 'cancelled'; runId: string; reason: 'user' | 'superseded' }
export interface RunSummary {
  runId: string
  draftRevision: number
  startedAt: string
  outcome: 'http' | 'network-error' | 'cancelled' | 'timeout' | 'body-limit'
  status: number | null
  totalMs: number | null
  queueMs: number
  decodedBodyBytes: number
  metrics: TimingMetrics
  profileKey: string
  displayUrl: string
  method: string
  environmentRevision: number
  environmentId: string | null
}

export interface TimingMetrics {
  compileMs: number | null
  queueMs: number | null
  headersMs: number | null
  bodyMs: number | null
  networkMs: number | null
  decodeMs: number | null
  parseMs: number | null
  indexMs: number | null
}
export interface LiveTiming {
  runId: string
  fetchAt: number | null
  metrics: TimingMetrics
}
export const emptyMetrics = (): TimingMetrics => ({
  compileMs: null,
  queueMs: null,
  headersMs: null,
  bodyMs: null,
  networkMs: null,
  decodeMs: null,
  parseMs: null,
  indexMs: null,
})
