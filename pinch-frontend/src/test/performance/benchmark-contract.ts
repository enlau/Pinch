export interface BenchmarkCounts {
  tabs: number
  files: number
  executions: { running: number; queued: number; owned: number }
  responses: { entries: number; bytes: number; objectUrls: number; subscribers: number }
  inspector: { jobs: number; ready: number; workers: number; subscribers: number }
}
export interface BenchmarkAPI {
  seed(count?: number): void
  runFour(): void
  parseFour(): void
  createUrls(): void
  begin(): void
  finish(): {
    input: number[]
    switches: number[]
    longTasks: number[]
    dispatches: { startMs: number; durationMs: number }[]
  }
  clear(): void
  counts(): BenchmarkCounts
  completed(): number
}
declare global {
  interface Window {
    pinchBenchmark: BenchmarkAPI
  }
}
