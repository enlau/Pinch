import { useStore } from 'zustand'
import { Globe2, Plus } from 'lucide-react'
import type { TabStore } from '@/features/tabs/model/create-tab-store'
import type { Variable } from '@/features/variables/model/types'
import { useWorkspaceRuntime } from './workspace-context'

function EnvironmentVariableRow({
  environmentId,
  index,
}: {
  environmentId: string | null
  index: number
}) {
  const { environmentStore } = useWorkspaceRuntime()
  const variable = useStore(environmentStore, (state) =>
    environmentId === null
      ? state.globals[index]
      : state.environments.find((environment) => environment.id === environmentId)?.variables[
          index
        ],
  )
  if (!variable) return null
  const patch = (change: Partial<Variable>) =>
    environmentStore.setState((state) => ({
      ...(environmentId === null
        ? {
            globals: state.globals.map((item, row) =>
              row === index ? { ...item, ...change } : item,
            ),
          }
        : {
            environments: state.environments.map((environment) =>
              environment.id === environmentId
                ? {
                    ...environment,
                    variables: environment.variables.map((item, row) =>
                      row === index ? { ...item, ...change } : item,
                    ),
                  }
                : environment,
            ),
          }),
      revision: state.revision + 1,
    }))
  return (
    <div className="sidebar-variable-row">
      <label className="sidebar-variable-toggle">
        <input
          type="checkbox"
          aria-label={`Enable ${variable.name || `variable ${index + 1}`}`}
          checked={variable.enabled !== false}
          onChange={(event) => patch({ enabled: event.target.checked })}
        />
      </label>
      <div>
        <input
          aria-label={`Variable name ${index + 1}`}
          placeholder="Variable name"
          value={variable.name}
          onChange={(event) => patch({ name: event.target.value })}
        />
        <input
          aria-label={`Variable value ${index + 1}`}
          placeholder="Value"
          type={variable.secret ? 'password' : 'text'}
          autoComplete="off"
          value={variable.value}
          onChange={(event) => patch({ value: event.target.value })}
        />
        <label className="sidebar-variable-secret">
          <input
            type="checkbox"
            aria-label={`Secret ${variable.name || `variable ${index + 1}`}`}
            checked={variable.secret === true}
            onChange={(event) => patch({ secret: event.target.checked })}
          />
          Secret
        </label>
      </div>
    </div>
  )
}

function EnvironmentPane({ activeTab }: { activeTab: TabStore | null }) {
  const runtime = useWorkspaceRuntime()
  const { environmentStore } = runtime
  const environments = useStore(environmentStore, (state) => state.environments)
  const globals = useStore(environmentStore, (state) => state.globals)
  const defaultId = useStore(environmentStore, (state) => state.defaultId)
  const tabEnvironmentId = useStore(activeTab ?? environmentStore, (state) =>
    'draft' in state ? state.draft.environmentId : state.defaultId,
  )
  const selectedId = activeTab ? tabEnvironmentId : defaultId
  const selected = environments.find((environment) => environment.id === selectedId)
  const count = selected ? selected.variables.length : globals.length
  const changeSelection = (id: string | null) => {
    if (activeTab) activeTab.getState().setEnvironment(id)
    else environmentStore.setState((state) => ({ defaultId: id, revision: state.revision + 1 }))
  }
  const addVariable = () => {
    const variable = {
      id: crypto.randomUUID(),
      name: '',
      value: '',
      enabled: true,
      secret: false,
    }
    environmentStore.setState((state) => ({
      ...(selected
        ? {
            environments: state.environments.map((environment) =>
              environment.id === selected.id
                ? { ...environment, variables: [...environment.variables, variable] }
                : environment,
            ),
          }
        : { globals: [...state.globals, variable] }),
      revision: state.revision + 1,
    }))
  }
  const addEnvironment = () => {
    const id = crypto.randomUUID()
    environmentStore.setState((state) => ({
      environments: [...state.environments, { id, name: 'New environment', variables: [] }],
      revision: state.revision + 1,
    }))
    changeSelection(id)
  }
  return (
    <div
      className="sidebar-explorer"
      role="tabpanel"
      id="sidebar-pane-environments"
      aria-labelledby="sidebar-tab-environments"
    >
      <div className="sidebar-section-title">
        <span>ENVIRONMENTS</span>
        <span className="count">{count}</span>
      </div>
      <div className="environment-explorer-body">
        <label className="sidebar-field-label">
          Active environment
          <select
            aria-label="Sidebar environment"
            value={selectedId ?? ''}
            onChange={(event) => changeSelection(event.target.value || null)}
          >
            <option value="">Workspace globals</option>
            {environments.map((environment) => (
              <option key={environment.id} value={environment.id}>
                {environment.name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="collection-shortcut"
          disabled={environments.length >= 100}
          onClick={addEnvironment}
        >
          <Plus size={14} />
          Environment
        </button>
        <div className="sidebar-variable-heading">
          <Globe2 size={13} />
          <span>{selected?.name ?? 'Workspace globals'}</span>
        </div>
        {count === 0 && <p className="sidebar-empty-note">No variables in this scope.</p>}
        {Array.from({ length: count }, (_, index) => (
          <EnvironmentVariableRow
            key={`${selectedId ?? 'globals'}-${index}`}
            environmentId={selectedId}
            index={index}
          />
        ))}
        <button className="collection-shortcut" disabled={count >= 500} onClick={addVariable}>
          <Plus size={14} />
          Variable
        </button>
      </div>
    </div>
  )
}

export function EnvironmentExplorer() {
  const runtime = useWorkspaceRuntime()
  const activeTabId = useStore(runtime.workspaceStore, (state) => state.activeTabId)
  const activeTab = activeTabId ? (runtime.tabStores.get(activeTabId) ?? null) : null
  return <EnvironmentPane key={activeTabId ?? 'empty'} activeTab={activeTab} />
}
