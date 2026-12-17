import type { ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import type { EnvironmentCatalog } from '../model/environment-store'
import type { Variable } from '../model/types'

function Variables({
  rows,
  label,
  onChange,
}: {
  rows: readonly Variable[]
  label: string
  onChange(rows: Variable[]): void
}) {
  const patch = (index: number, update: Partial<Variable>) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, ...update } : r)))
  return (
    <div className="environment-fields">
      {rows.map((row, index) => (
        <div className="environment-row" key={row.id ?? index}>
          <input
            type="checkbox"
            aria-label={`Enable ${label} ${index + 1}`}
            checked={row.enabled !== false}
            onChange={(e) => patch(index, { enabled: e.target.checked })}
          />
          <input
            aria-label={`${label} name ${index + 1}`}
            placeholder="Name"
            value={row.name}
            onChange={(e) => patch(index, { name: e.target.value })}
          />
          <input
            aria-label={`${label} value ${index + 1}`}
            placeholder="Value"
            type={row.secret ? 'password' : 'text'}
            autoComplete="off"
            value={row.value}
            onChange={(e) => patch(index, { value: e.target.value })}
          />
          <label>
            <input
              type="checkbox"
              aria-label={`Secret ${label} ${index + 1}`}
              checked={row.secret === true}
              onChange={(e) => patch(index, { secret: e.target.checked })}
            />
            Secret
          </label>
          <Button
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
            aria-label={`Remove ${label} ${index + 1}`}
          >
            Remove
          </Button>
        </div>
      ))}
      <Button
        disabled={rows.length >= 500}
        onClick={() =>
          onChange([
            ...rows,
            { id: crypto.randomUUID(), name: '', value: '', enabled: true, secret: false },
          ])
        }
      >
        Add {label.toLowerCase()}
      </Button>
    </div>
  )
}
export function EnvironmentPage({
  catalog,
  onChange,
  connection,
}: {
  catalog: EnvironmentCatalog
  onChange(catalog: EnvironmentCatalog): void
  connection: ReactNode
}) {
  return (
    <div className="settings-page">
      <div className="page-heading">
        <span className="eyebrow">WORKSPACE SETTINGS</span>
        <h1>Environments</h1>
        <p>
          Tab overrides → selected environment → workspace globals. Changes apply to your next Send.
        </p>
      </div>
      <section className="settings-card">
        <h2>Workspace globals</h2>
        <Variables
          rows={catalog.globals}
          label="Global"
          onChange={(globals) => onChange({ ...catalog, globals })}
        />
      </section>
      {catalog.environments.map((environment) => (
        <section className="settings-card" key={environment.id}>
          <h2>{environment.name}</h2>
          <label className="field-label">
            Environment name
            <input
              aria-label={`Name for ${environment.name}`}
              value={environment.name}
              maxLength={120}
              onChange={(e) =>
                onChange({
                  ...catalog,
                  environments: catalog.environments.map((item) =>
                    item.id === environment.id ? { ...item, name: e.target.value } : item,
                  ),
                })
              }
            />
          </label>
          <Variables
            rows={environment.variables}
            label={`${environment.name} variable`}
            onChange={(variables) =>
              onChange({
                ...catalog,
                environments: catalog.environments.map((item) =>
                  item.id === environment.id ? { ...item, variables } : item,
                ),
              })
            }
          />
          <Button
            onClick={() =>
              onChange({
                ...catalog,
                environments: catalog.environments.filter((e) => e.id !== environment.id),
                defaultId: catalog.defaultId === environment.id ? null : catalog.defaultId,
              })
            }
          >
            Delete {environment.name}
          </Button>
        </section>
      ))}
      <div className="settings-card">
        <Button
          disabled={catalog.environments.length >= 100}
          onClick={() =>
            onChange({
              ...catalog,
              environments: [
                ...catalog.environments,
                { id: crypto.randomUUID(), name: 'New environment', variables: [] },
              ],
            })
          }
        >
          New environment
        </Button>
        <label className="field-label">
          Default for new requests
          <select
            value={catalog.defaultId ?? ''}
            onChange={(e) => onChange({ ...catalog, defaultId: e.target.value || null })}
          >
            <option value="">No environment</option>
            {catalog.environments.map((e) => (
              <option value={e.id} key={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <p className="input-help">
          Secret values stay in memory. Non-secret definitions are saved only when workspace draft
          persistence is enabled.
        </p>
      </div>
      {connection}
    </div>
  )
}
