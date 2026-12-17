import { memo, useRef, useState } from 'react'
import { Copy, MoreHorizontal, MoveLeft, MoveRight, X } from 'lucide-react'
import { useStore } from 'zustand'
import type { TabStore } from '../model/create-tab-store'
import { selectDirty, selectMethod, selectRunPhase } from '../model/tab-selectors'
export interface RequestTabProps {
  store: TabStore
  selected: boolean
  canMoveLeft: boolean
  canMoveRight: boolean
  canDuplicate: boolean
  onSelect(id: string): void
  onClose(id: string): void
  onDuplicate(id: string): void
  onMove(id: string, direction: -1 | 1): void
  onRename(id: string, name: string): void
}
export const RequestTab = memo(function RequestTab({
  store,
  selected,
  onSelect,
  onClose,
  onDuplicate,
  onMove,
  onRename,
  canMoveLeft,
  canMoveRight,
  canDuplicate,
}: RequestTabProps) {
  const id = useStore(store, (s) => s.id)
  const title = useStore(store, (s) => s.name)
  const method = useStore(store, selectMethod)
  const dirty = useStore(store, selectDirty)
  const phase = useStore(store, selectRunPhase)
  const menu = useRef<HTMLDetailsElement>(null)
  const cancelled = useRef(false)
  const [editing, setEditing] = useState(false)
  const [editedName, setEditedName] = useState(title)
  const action = (run: () => void) => {
    if (menu.current) menu.current.open = false
    run()
  }
  return (
    <div
      className={`request-tab ${selected ? 'is-selected' : ''}`}
      role="presentation"
      data-request-tab-id={id}
      draggable={!editing}
    >
      <button
        role="tab"
        id={`tab-${id}`}
        aria-selected={selected}
        aria-controls={`panel-${id}`}
        tabIndex={selected ? 0 : -1}
        onClick={() => onSelect(id)}
        title={`${title}${dirty ? ' — modified' : ''}`}
        aria-label={editing ? `${method} ${title}` : undefined}
      >
        <span className="method-label">{method}</span>
        {!editing && (
          <span
            className="request-tab-title"
            onDoubleClick={(event) => {
              if (!selected) return
              event.preventDefault()
              event.stopPropagation()
              setEditedName(title)
              cancelled.current = false
              setEditing(true)
            }}
          >
            {title}
          </span>
        )}
        {dirty && <span className="dirty-dot" aria-label="Modified" />}
        {['queued', 'sending', 'receiving'].includes(phase) && (
          <span className="tab-run-state">{phase}</span>
        )}
      </button>
      {editing && (
        <input
          autoFocus
          className="request-tab-name-input"
          aria-label="Rename request tab"
          value={editedName}
          maxLength={120}
          onChange={(event) => setEditedName(event.target.value)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              cancelled.current = true
              event.currentTarget.blur()
            }
          }}
          onBlur={() => {
            setEditing(false)
            if (!cancelled.current) onRename(id, editedName)
          }}
        />
      )}
      <details
        className="tab-menu"
        ref={menu}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.currentTarget.open = false
            event.currentTarget.querySelector('summary')?.focus()
          }
        }}
      >
        <summary aria-label={`Actions for ${title}`} title="Request actions">
          <MoreHorizontal size={14} />
        </summary>
        <div className="tab-menu-items">
          <button disabled={!canDuplicate} onClick={() => action(() => onDuplicate(id))}>
            <Copy size={14} />
            Duplicate request
          </button>
          <button disabled={!canMoveLeft} onClick={() => action(() => onMove(id, -1))}>
            <MoveLeft size={14} />
            Move left
          </button>
          <button disabled={!canMoveRight} onClick={() => action(() => onMove(id, 1))}>
            <MoveRight size={14} />
            Move right
          </button>
          <button onClick={() => action(() => onClose(id))}>
            <X size={14} />
            Close request
          </button>
        </div>
      </details>
      <button
        className="tab-close"
        aria-label={`Close ${title}`}
        title="Close request"
        onClick={() => onClose(id)}
      >
        <X size={13} />
      </button>
    </div>
  )
})
