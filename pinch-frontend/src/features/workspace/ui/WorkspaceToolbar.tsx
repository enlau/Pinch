import { useStore } from 'zustand'
import { Link } from 'react-router-dom'
import { Settings2 } from 'lucide-react'
import { EnvironmentSelector } from '@/features/variables/ui/EnvironmentSelector'
import { useRequestTab } from '@/features/tabs/ui/tab-context'
import { useWorkspaceRuntime } from './workspace-context'

export function WorkspaceToolbar() {
  const { environmentStore } = useWorkspaceRuntime()
  const environments = useStore(environmentStore, (s) => s.environments)
  const environmentId = useRequestTab((s) => s.draft.environmentId)
  const setEnvironment = useRequestTab((s) => s.setEnvironment)
  return (
    <div className="workspace-toolbar">
      <div className="breadcrumb">
        Personal workspace <span>/</span> <strong>Request builder</strong>
      </div>
      <div className="toolbar-actions">
        <EnvironmentSelector
          environments={environments}
          value={environmentId}
          onChange={setEnvironment}
        />
        <Link
          className="icon-link"
          to="/environments"
          aria-label="Configure environments"
          title="Configure environments"
        >
          <Settings2 size={16} />
        </Link>
      </div>
    </div>
  )
}
