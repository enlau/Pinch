import { useStore } from 'zustand'
import { Save } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useWorkspaceRuntime } from './workspace-context'
const descriptions = {
  off: 'Session only',
  restoring: 'Restoring drafts…',
  saving: 'Saving drafts…',
  saved: 'Drafts saved',
  error: 'Draft storage issue',
} as const
export function DraftPersistenceControl() {
  const { persistence } = useWorkspaceRuntime()
  const enabled = useStore(persistence.store, (s) => s.enabled)
  const phase = useStore(persistence.store, (s) => s.phase)
  const available = useStore(persistence.store, (s) => s.available)
  return (
    <details className="persistence-control">
      <summary>
        <Save size={14} />
        <span role="status">{descriptions[phase]}</span>
      </summary>
      <div className="persistence-popover">
        <label>
          <input
            type="checkbox"
            checked={enabled}
            disabled={!available}
            onChange={(e) => {
              void persistence.setEnabled(e.target.checked)
            }}
          />
          Remember drafts in this browser tab
        </label>
        <p>
          URLs, bodies, non-secret fields, environments, collections, tab order, and layout save
          automatically across reloads. Draft text may contain sensitive data; turn this off to keep
          drafts only in this browser window.
        </p>
        <p>
          Auth tokens, secret-marked fields, and file contents are never saved. Turning this off
          deletes this tab’s saved snapshot.
        </p>
        {enabled && (
          <Button
            onClick={() => {
              void persistence.flush()
            }}
          >
            Save now
          </Button>
        )}
      </div>
    </details>
  )
}
export function WorkspaceNotice() {
  const { persistence } = useWorkspaceRuntime()
  const notice = useStore(persistence.store, (s) => s.notice)
  if (!notice) return null
  return (
    <div className="workspace-notice" role="status">
      <span>{notice}</span>
      <button aria-label="Dismiss workspace notice" onClick={persistence.dismissNotice}>
        Dismiss
      </button>
    </div>
  )
}
