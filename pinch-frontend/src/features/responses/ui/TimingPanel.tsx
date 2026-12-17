import type { TimingMetrics } from '../model/types'
import { formatMs } from '../model/format-timing'
const stages: { key: keyof TimingMetrics; label: string }[] = [
  { key: 'queueMs', label: 'Queue' },
  { key: 'compileMs', label: 'Compile' },
  { key: 'headersMs', label: 'Headers available' },
  { key: 'bodyMs', label: 'Body streams' },
  { key: 'networkMs', label: 'Network total' },
  { key: 'decodeMs', label: 'Worker decode' },
  { key: 'parseMs', label: 'Worker parse' },
  { key: 'indexMs', label: 'Worker index (cumulative)' },
]
export function TimingPanel({ metrics }: { metrics: TimingMetrics }) {
  const max = Math.max(
    1,
    ...Object.values(metrics).filter((value): value is number => value !== null),
  )
  return (
    <section className="timing-panel" aria-label="Request timing milestones">
      <h3>Timing milestones</h3>
      <p className="input-help">
        Observed browser durations, displayed to 0.001 ms. Timer precision depends on the browser.
        Headers is not wire TTFB; DNS, TCP and TLS timing are unavailable.
      </p>
      <dl>
        {stages.map(({ key, label }) => (
          <div className="timing-row" key={key}>
            <dt>{label}</dt>
            <dd>
              <span className="timing-track" aria-hidden="true">
                <span style={{ width: `${((metrics[key] ?? 0) / max) * 100}%` }} />
              </span>
              <output>{formatMs(metrics[key])}</output>
            </dd>
          </div>
        ))}
      </dl>
      <p className="input-help">
        Network total includes headers and body consumption. Queue, compile and worker costs are
        separate. Incomplete milestones stay unavailable. Worker measurements appear after opening
        JSON tree.
      </p>
    </section>
  )
}
