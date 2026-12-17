import { virtualWindow } from '../model/virtual-window'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useStore } from 'zustand'
import type { JsonInspector, JsonSession } from '../application/json-inspector'
import { TREE_ROW_HEIGHT } from '../model/json-protocol'
function TreeRows({ session }: { session: JsonSession }) {
  const state = useStore(session.store)
  const viewport = useRef<HTMLDivElement>(null)
  const frame = useRef<number | null>(null)
  const prefix = useId()
  const [offset, setOffset] = useState(0)
  const pendingFocus = useRef(false)
  const lastFocusRequest = useRef<number | null>(null)
  const reply = state.reply
  useEffect(() => {
    if (!reply || !viewport.current) return
    const container = viewport.current
    const geometry = virtualWindow(reply.total, container.clientHeight, container.scrollTop)
    if (reply.focus !== null && lastFocusRequest.current !== reply.requestId) {
      pendingFocus.current = true
      lastFocusRequest.current = reply.requestId
    }
    if (!pendingFocus.current) return
    const focus = state.selectedIndex
    if (!geometry.scaled) {
      const top = focus * TREE_ROW_HEIGHT
      if (
        top < container.scrollTop ||
        top + TREE_ROW_HEIGHT > container.scrollTop + container.clientHeight
      )
        container.scrollTop = Math.max(0, top - container.clientHeight / 2)
      document
        .getElementById(`${prefix}-${focus}`)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      pendingFocus.current = false
      return
    }
    if (focus < geometry.first || focus >= geometry.first + geometry.visible) {
      container.scrollTop = geometry.scrollTo(Math.max(0, focus - Math.floor(geometry.visible / 2)))
      return
    }
    const element = document.getElementById(`${prefix}-${focus}`)
    if (element) {
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      pendingFocus.current = false
    }
  }, [reply, prefix, offset, state.selectedIndex])
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    },
    [],
  )
  if (state.error) return <p role="alert">{state.error}</p>
  if (!reply) return <p role="status">Indexing JSON in a background worker…</p>
  const geometry = virtualWindow(reply.total, 334, offset)
  const activeRow = reply.rows.find((r) => r.index === state.selectedIndex) ?? reply.rows[0]
  return (
    <>
      <p className="input-help" id={`${prefix}-help`}>
        Parsed JavaScript values; large numbers may lose precision. Raw bytes remain authoritative.
        Use arrows to navigate, Enter to expand, Home/End to jump. Type-ahead searches up to 1,000
        rows.
      </p>
      {reply.notice && <p role="status">{reply.notice}</p>}
      <div
        className="json-tree"
        role="tree"
        aria-label="JSON response"
        aria-describedby={`${prefix}-help`}
        aria-busy={state.busy}
        aria-activedescendant={activeRow ? `${prefix}-${activeRow.index}` : undefined}
        tabIndex={0}
        ref={viewport}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey || event.key === 'Tab') return
          if (
            [
              'ArrowDown',
              'ArrowUp',
              'ArrowLeft',
              'ArrowRight',
              'Home',
              'End',
              'PageDown',
              'PageUp',
              'Enter',
              ' ',
            ].includes(event.key) ||
            event.key.length === 1
          ) {
            event.preventDefault()
            if (!state.busy && activeRow)
              session.request({ type: 'key', index: activeRow.index, key: event.key })
          }
        }}
        onScroll={(event) => {
          setOffset(event.currentTarget.scrollTop)
          if (frame.current !== null) cancelAnimationFrame(frame.current)
          frame.current = requestAnimationFrame(() => {
            frame.current = null
            if (!viewport.current) return
            const start = Math.max(
              0,
              virtualWindow(
                session.store.getState().reply?.total ?? 1,
                viewport.current.clientHeight,
                viewport.current.scrollTop,
              ).first - 6,
            )
            if (start !== session.store.getState().reply?.start)
              session.request({ type: 'page', start })
          })
        }}
      >
        <div role="presentation" style={{ height: geometry.height, position: 'relative' }}>
          {reply.rows.map((row) => (
            <div
              key={row.pointer}
              id={`${prefix}-${row.index}`}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-posinset={row.position}
              aria-setsize={row.setSize}
              aria-expanded={row.expandable ? row.expanded : undefined}
              aria-selected={activeRow?.pointer === row.pointer}
              title={`JSON Pointer: ${row.pointer || '(root)'}`}
              data-pointer={row.pointer}
              className={`json-row json-${row.kind}`}
              style={{
                top: geometry.scaled
                  ? offset + (row.index - geometry.first) * TREE_ROW_HEIGHT
                  : row.index * TREE_ROW_HEIGHT,
                height: TREE_ROW_HEIGHT,
                paddingInlineStart: 8 + row.depth * 18,
              }}
              onClick={() => {
                viewport.current?.focus()
                if (!state.busy)
                  session.request(
                    row.expandable
                      ? { type: 'toggle', pointer: row.pointer }
                      : { type: 'key', index: row.index, key: '' },
                  )
              }}
            >
              <span aria-hidden="true" className="json-chevron">
                {row.expandable ? (row.expanded ? '▾' : '▸') : '·'}
              </span>
              <span className="json-key">{row.key}</span>
              <span className="json-value">{row.preview}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="input-help">
        {reply.total.toLocaleString()} visible tree rows · {reply.rows.length} mounted · JSON
        Pointer: <code>{activeRow?.pointer || '(root)'}</code>
      </p>
    </>
  )
}
export function JsonTree({
  inspector,
  runId,
  blob,
}: {
  inspector: JsonInspector
  runId: string
  blob: Blob
}) {
  const session = useSyncExternalStore(inspector.subscribe, () => inspector.get(runId))
  useEffect(() => {
    inspector.open(runId, blob)
  }, [inspector, runId, blob])
  return session ? (
    <TreeRows key={runId} session={session} />
  ) : (
    <p role="status">Starting JSON worker…</p>
  )
}
