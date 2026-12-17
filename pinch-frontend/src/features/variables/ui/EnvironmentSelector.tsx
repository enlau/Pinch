import { Globe2 } from 'lucide-react'
import type { EnvironmentSummary } from '../model/types'

export function EnvironmentSelector({
  environments,
  value,
  onChange,
}: {
  environments: readonly EnvironmentSummary[]
  value: string | null
  onChange(value: string | null): void
}) {
  return (
    <label className="environment-select">
      <Globe2 size={15} aria-hidden="true" />
      <span className="sr-only">Active environment</span>
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">No environment</option>
        {environments.map((environment) => (
          <option key={environment.id} value={environment.id}>
            {environment.name}
          </option>
        ))}
      </select>
    </label>
  )
}
