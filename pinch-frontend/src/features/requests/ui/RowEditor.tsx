import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import type { TextRow, TextRowPatch } from '../model/request'
export function RowEditor({
  rows,
  label,
  onAdd,
  onPatch,
  onRemove,
}: {
  rows: readonly TextRow[]
  label: string
  onAdd(): void
  onPatch(id: string, patch: TextRowPatch): void
  onRemove(id: string): void
}) {
  return (
    <div className="rows-editor">
      {rows.length === 0 && (
        <p className="empty-rows">No {label.toLowerCase()} fields. Add a field to get started.</p>
      )}
      {rows.map((row, index) => (
        <div className="field-row" key={row.id}>
          <input
            type="checkbox"
            aria-label={`Enable ${label} ${index + 1}`}
            checked={row.enabled}
            onChange={(e) => onPatch(row.id, { enabled: e.target.checked })}
          />
          <input
            aria-label={`${label} name ${index + 1}`}
            placeholder="Name"
            value={row.name}
            onChange={(e) => onPatch(row.id, { name: e.target.value })}
            spellCheck={false}
          />
          <input
            aria-label={`${label} value ${index + 1}`}
            placeholder="Value"
            type={row.secret ? 'password' : 'text'}
            value={row.value}
            onChange={(e) => onPatch(row.id, { value: e.target.value })}
            autoComplete="off"
            spellCheck={false}
          />
          <label className="secret-toggle">
            <input
              type="checkbox"
              aria-label={`Keep ${label} ${index + 1} secret`}
              checked={row.secret}
              onChange={(e) => onPatch(row.id, { secret: e.target.checked })}
            />
            Secret
          </label>
          <Button
            variant="ghost"
            aria-label={`Remove ${label} ${index + 1}`}
            onClick={() => onRemove(row.id)}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      ))}
      <Button variant="ghost" onClick={onAdd}>
        <Plus size={14} />
        Add {label.toLowerCase()}
      </Button>
    </div>
  )
}
