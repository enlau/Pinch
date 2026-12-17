import { lazy, memo, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Braces } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import type { ResponseRepository } from '../application/response-repository'
import type { JsonInspector } from '../application/json-inspector'
import { emptyMetrics, type ExecutionState, type LiveTiming, type RunSummary } from '../model/types'
import { TimingPanel } from './TimingPanel'
import { formatMs } from '../model/format-timing'
import { PerformancePanel } from './PerformancePanel'
const JsonTree = lazy(() => import('./JsonTree').then((module) => ({ default: module.JsonTree })))
type View = 'raw' | 'json' | 'timing' | 'profiles'
function LiveElapsed({ timing, busy }: { timing: LiveTiming | null; busy: boolean }) {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => setNow(performance.now()), 100)
    return () => clearInterval(timer)
  }, [busy])
  if (!busy || timing?.fetchAt == null) return null
  return (
    <span className="live-elapsed">{Math.max(0, now - timing.fetchAt).toFixed(1)} ms elapsed</span>
  )
}
export const ResponsePanel = memo(function ResponsePanel({
  repository,
  inspector,
  execution,
  history,
  liveTiming,
  previousRef,
}: {
  repository: ResponseRepository
  inspector: JsonInspector
  execution: ExecutionState
  history: readonly RunSummary[]
  liveTiming: LiveTiming | null
  previousRef: string | null
}) {
  const [view, setView] = useState<View>('raw')
  const runId = 'runId' in execution ? execution.runId : null
  const current = useSyncExternalStore(repository.subscribe, () => repository.get(runId))
  const previous = useSyncExternalStore(repository.subscribe, () => repository.get(previousRef))
  const response = current ?? (previousRef !== runId ? previous : null)
  const displayId = current ? runId : response ? previousRef : null
  const isPrevious = Boolean(response && displayId !== runId)
  const busy = ['queued', 'sending', 'receiving'].includes(execution.phase)
  const summary = history.find((run) => run.runId === runId)
  const metrics = summary?.metrics ?? liveTiming?.metrics ?? emptyMetrics()
  const blob = useMemo(
    () => (response?.complete && displayId ? repository.download(displayId) : null),
    [repository, displayId, response?.complete],
  )
  useEffect(() => {
    if (displayId) repository.touch(displayId)
  }, [repository, displayId])
  const download = () => {
    if (!displayId) return
    const url = repository.createDownloadUrl(displayId)
    if (!url) return
    const link = document.createElement('a')
    link.href = url
    link.download = response?.complete ? 'response.bin' : 'response-partial.bin'
    link.click()
  }
  const label =
    execution.phase === 'idle'
      ? 'No request sent'
      : execution.phase === 'failed'
        ? execution.category === 'timeout'
          ? 'Timed out'
          : 'Request failed'
        : execution.phase
  return (
    <div className="response-panel">
      <div className="response-heading">
        <h2>Response</h2>
        <LiveElapsed timing={liveTiming} busy={busy} />
        <span role="status">
          {label}
          {response ? ` · HTTP ${response.status}` : ''}
        </span>
      </div>
      {execution.phase === 'idle' ? (
        <div className="response-empty">
          <Braces size={30} />
          <h3>A little request. A lot of insight.</h3>
          <p>Your response body, headers, and timing will appear here after you send a request.</p>
        </div>
      ) : (
        <div className="response-content">
          <div className="response-views" role="group" aria-label="Response views">
            {(
              [
                ['raw', 'Raw body'],
                ['json', 'JSON tree'],
                ['timing', 'Timing'],
                ['profiles', 'Performance'],
              ] as const
            ).map(([id, title]) => (
              <Button
                key={id}
                aria-pressed={view === id}
                onClick={() => setView(id)}
                disabled={id === 'json' && (!blob || isPrevious || response?.bytes === 0)}
              >
                {title}
              </Button>
            ))}
          </div>
          {summary && (
            <p className="input-help">
              {formatMs(summary.totalMs)} network · {formatMs(summary.queueMs)} queued ·{' '}
              {summary.decodedBodyBytes.toLocaleString()} decoded bytes
            </p>
          )}
          {execution.phase === 'failed' && (
            <p role="alert">
              {execution.category === 'timeout'
                ? 'The request exceeded its timeout.'
                : execution.category === 'body-limit'
                  ? 'The response reached a body or memory limit. Partial bytes are retained.'
                  : 'The request could not complete. Check network access, server CORS settings, and redirect policy.'}
            </p>
          )}
          {isPrevious && (
            <p role="status">
              Previous completed response. The new run has not supplied response headers.
            </p>
          )}
          {view === 'timing' ? (
            <TimingPanel metrics={metrics} />
          ) : view === 'profiles' ? (
            <PerformancePanel history={history} />
          ) : (
            <>
              {!response && (
                <p>
                  {execution.phase === 'queued'
                    ? 'Waiting for an available execution slot.'
                    : execution.phase === 'sending'
                      ? 'Waiting for response headers…'
                      : execution.phase === 'complete'
                        ? 'This response body was evicted to stay within the workspace memory limit. Send again to retrieve it.'
                        : 'No response body is available.'}
                </p>
              )}
              {response && (
                <>
                  <div className="response-actions">
                    <span>
                      {response.bytes.toLocaleString()} bytes ·{' '}
                      {response.complete ? 'Complete' : 'Incomplete'} ·{' '}
                      {response.mediaType || 'Unspecified media type'}
                    </span>
                    <Button onClick={download}>
                      Download {response.complete ? 'body' : 'partial body'}
                    </Button>
                  </div>
                  {response.failure && <p role="alert">{response.failure}</p>}
                  <details>
                    <summary>Response headers ({response.headers.length})</summary>
                    <dl>
                      {response.headers.map(([name, value]) => (
                        <div key={name}>
                          <dt>{name}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <p className="input-help">
                      Only headers exposed by the server’s CORS policy are visible.
                    </p>
                  </details>
                  {view === 'json' && blob && displayId && !isPrevious && response.bytes > 0 ? (
                    <Suspense fallback={<p role="status">Loading JSON viewer…</p>}>
                      <JsonTree inspector={inspector} runId={displayId} blob={blob} />
                    </Suspense>
                  ) : (
                    <>
                      <pre className="response-source" aria-label="Response body">
                        {response.textual
                          ? response.preview || '(empty body)'
                          : 'Binary body. Download the original bytes to inspect this response.'}
                      </pre>
                      {response.preview.length >= 65_536 && (
                        <p className="input-help">
                          UTF-8 preview limited to 64 Ki characters. Download the retained body to
                          inspect all bytes.
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
})
