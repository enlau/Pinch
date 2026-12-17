import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'
export function TabStrip({
  children,
  onCreate,
  canCreate,
  onReorder,
  onMove,
  onClose,
}: {
  children: ReactNode
  onCreate(): void
  canCreate: boolean
  onReorder(id: string, target: string, position: 'before' | 'after'): void
  onMove(id: string, direction: -1 | 1): void
  onClose(id: string): void
}) {
  return (
    <div className="tab-strip">
      <div
        className="tab-list"
        role="tablist"
        aria-label="Open requests"
        onDragStart={(event) => {
          const target = (event.target as HTMLElement).closest<HTMLElement>('[data-request-tab-id]')
          const id = target?.dataset.requestTabId
          if (id) {
            event.dataTransfer.setData('application/x-pinch-tab', id)
            event.dataTransfer.effectAllowed = 'move'
          }
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('application/x-pinch-tab')) {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          const id = event.dataTransfer.getData('application/x-pinch-tab')
          const target = (event.target as HTMLElement).closest<HTMLElement>('[data-request-tab-id]')
          const targetId = target?.dataset.requestTabId
          if (id && target && targetId) {
            const rect = target.getBoundingClientRect()
            onReorder(id, targetId, event.clientX > rect.left + rect.width / 2 ? 'after' : 'before')
          }
        }}
        onKeyDown={(event) => {
          const target = event.target as HTMLButtonElement
          if (target.getAttribute('role') !== 'tab') return
          const id = target.closest<HTMLElement>('[data-request-tab-id]')?.dataset.requestTabId
          if (id && event.key === 'Delete') {
            event.preventDefault()
            onClose(id)
            return
          }
          if (id && event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
            event.preventDefault()
            onMove(id, event.key === 'ArrowLeft' ? -1 : 1)
            return
          }
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          const tabs = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
          )
          const current = tabs.indexOf(target)
          if (current < 0) return
          event.preventDefault()
          const index =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? tabs.length - 1
                : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
          tabs[index]?.focus()
          tabs[index]?.click()
        }}
      >
        {children}
      </div>
      <button
        className="new-tab"
        aria-label="New request"
        title={canCreate ? 'New request' : 'Maximum open requests reached'}
        disabled={!canCreate}
        onClick={onCreate}
      >
        <Plus size={17} />
      </button>
      <span className="tab-strip-label">WORKSPACE</span>
    </div>
  )
}
