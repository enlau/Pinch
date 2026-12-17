export interface JsonRow {
  index: number
  pointer: string
  parent: string | null
  key: string
  kind: string
  preview: string
  depth: number
  position: number
  setSize: number
  expandable: boolean
  expanded: boolean
}
export interface WorkerMetrics {
  decodeMs: number | null
  parseMs: number | null
  indexMs: number | null
}
export type TreeCommand =
  | { type: 'page'; start: number }
  | { type: 'toggle'; pointer: string }
  | { type: 'key'; index: number; key: string }
export type JsonRequest = { runId: string; jobId: string; requestId: number } & (
  { type: 'init'; blob: Blob } | TreeCommand
)
export interface JsonReply {
  runId: string
  jobId: string
  requestId: number
  rows: JsonRow[]
  total: number
  start: number
  focus: number | null
  metrics: WorkerMetrics
  error: string | null
  notice: string | null
}
export const TREE_PAGE_SIZE = 32
export const TREE_ROW_HEIGHT = 28
