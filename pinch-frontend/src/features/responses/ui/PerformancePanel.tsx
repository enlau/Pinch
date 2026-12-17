import { useState } from 'react'
import { performanceProfile, type StatusFilter } from '../model/performance-profile'
import type { RunSummary } from '../model/types'
import { formatMs } from '../model/format-timing'
export function PerformancePanel({ history }: { history: readonly RunSummary[] }) {
  const [selected, setSelected] = useState('')
  const [status, setStatus] = useState<StatusFilter>('http')
  const groups = [...new Map(history.map((run) => [run.profileKey, run])).values()]
  const group = groups.find((g) => g.profileKey === selected) ?? groups.at(-1)
  const profile = performanceProfile(history, group?.profileKey ?? '', status)
  return (
    <section className="performance-panel" aria-label="Latency profiles">
      <h3>Latency profiles</h3>
      <div className="profile-filters">
        <label>
          Request group
          <select
            aria-label="Profile request group"
            value={group?.runId ?? ''}
            onChange={(e) =>
              setSelected(groups.find((g) => g.runId === e.target.value)?.profileKey ?? '')
            }
          >
            {groups.map((g) => (
              <option key={g.profileKey} value={g.runId}>
                {g.method} {g.displayUrl} · env {g.environmentId ?? 'none'} revision{' '}
                {g.environmentRevision}
              </option>
            ))}
          </select>
        </label>
        <label>
          Completed HTTP status
          <select
            aria-label="Profile status filter"
            value={status}
            onChange={(e) => setStatus(e.target.value as StatusFilter)}
          >
            <option value="http">All HTTP statuses</option>
            <option value="2xx">2xx only</option>
            <option value="4xx">4xx only</option>
            <option value="5xx">5xx only</option>
          </select>
        </label>
      </div>
      <div className="profile-stats">
        <span>{profile.count} samples</span>
        <span>
          Median <strong>{formatMs(profile.median)}</strong>
        </span>
        <span>
          p95 <strong>{formatMs(profile.p95)}</strong>
        </span>
      </div>
      <p className="input-help">
        Exact method, resolved URL and environment revision match. Completed HTTP runs only;
        cancellations, timeouts and local failures excluded. Nearest-rank p95.{' '}
        {profile.count < 20
          ? 'Small sample: descriptive, not statistically reliable.'
          : 'Recent history only (last 50 runs in this tab).'}
      </p>
      <div
        className="histogram"
        role="img"
        aria-label={`Network latency histogram: ${profile.count} samples; median ${formatMs(profile.median)}; p95 ${formatMs(profile.p95)}`}
      >
        {profile.bins.map((bin, i) => (
          <div key={i} title={`${formatMs(bin.min)}–${formatMs(bin.max)}: ${bin.count}`}>
            <span
              style={{
                height: `${(bin.count / Math.max(1, ...profile.bins.map((b) => b.count))) * 100}%`,
              }}
            />
            <small>{bin.count}</small>
          </div>
        ))}
      </div>
      <details>
        <summary>Histogram data</summary>
        <table>
          <thead>
            <tr>
              <th>Network duration (ms)</th>
              <th>Count</th>
            </tr>
          </thead>
          <tbody>
            {profile.bins.map((bin, i) => (
              <tr key={i}>
                <td>
                  {bin.min.toFixed(3)}–{bin.max.toFixed(3)}
                  {i === 7 ? ' inclusive' : ' (upper exclusive)'}
                </td>
                <td>{bin.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details>
        <summary>Run history ({history.length})</summary>
        <table>
          <thead>
            <tr>
              <th>Started</th>
              <th>Outcome</th>
              <th>HTTP</th>
              <th>Network</th>
            </tr>
          </thead>
          <tbody>
            {[...history].reverse().map((run) => (
              <tr key={run.runId}>
                <td>{new Date(run.startedAt).toLocaleTimeString()}</td>
                <td>{run.outcome}</td>
                <td>{run.status ?? '—'}</td>
                <td>{formatMs(run.metrics.networkMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}
