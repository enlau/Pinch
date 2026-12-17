import type { RunSummary } from './types'
export type StatusFilter = 'http' | '2xx' | '4xx' | '5xx'
export function performanceProfile(
  history: readonly RunSummary[],
  profileKey: string,
  status: StatusFilter,
) {
  const samples = history.filter(
    (run) =>
      run.profileKey === profileKey &&
      run.outcome === 'http' &&
      run.metrics.networkMs !== null &&
      Number.isFinite(run.metrics.networkMs) &&
      (status === 'http' || Math.floor((run.status ?? 0) / 100) === Number(status[0])),
  )
  const values = samples.map((s) => s.metrics.networkMs!).sort((a, b) => a - b)
  const count = values.length
  const median = count
    ? count % 2
      ? values[Math.floor(count / 2)]!
      : (values[count / 2 - 1]! + values[count / 2]!) / 2
    : null
  const p95 = count ? values[Math.ceil(0.95 * count) - 1]! : null
  const max = Math.max(1, ...values)
  const bins = Array.from({ length: 8 }, (_, index) => ({
    min: (max * index) / 8,
    max: (max * (index + 1)) / 8,
    count: 0,
  }))
  for (const value of values) bins[Math.min(7, Math.floor((value / max) * 8))]!.count++
  return { count, median, p95, bins, samples }
}
