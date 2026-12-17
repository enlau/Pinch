import { createContext, useContext } from 'react'
import type { WorkspaceRuntime } from '../application/workspace-runtime'

export const WorkspaceContext = createContext<WorkspaceRuntime | null>(null)

export function useWorkspaceRuntime(): WorkspaceRuntime {
  const runtime = useContext(WorkspaceContext)
  if (!runtime) throw new Error('useWorkspaceRuntime must be used within WorkspaceProvider.')
  return runtime
}
