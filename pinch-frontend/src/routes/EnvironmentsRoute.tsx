import { useStore } from 'zustand'
import { EnvironmentPage } from '@/features/variables/ui/EnvironmentPage'
import { ApiConnectionPanel } from '@/features/workspace/ui/ApiConnectionPanel'
import { useWorkspaceRuntime } from '@/features/workspace/ui/workspace-context'

export function EnvironmentsRoute() {
  const { environmentStore } = useWorkspaceRuntime()
  const catalog = useStore(environmentStore)
  return (
    <EnvironmentPage
      catalog={catalog}
      onChange={(next) =>
        environmentStore.setState({
          ...structuredClone(next),
          revision: environmentStore.getState().revision + 1,
        })
      }
      connection={<ApiConnectionPanel />}
    />
  )
}
