import { useEffect, useState, type ReactNode } from 'react'
import type { AppConfig } from '@/shared/config/env'
import type { Transport } from '@/shared/api/contracts'
import { createWorkspaceRuntime } from '../application/workspace-runtime'
import { WorkspaceContext } from './workspace-context'

export function WorkspaceProvider({
  config,
  transport,
  children,
}: {
  config: AppConfig
  transport?: Transport | undefined
  children: ReactNode
}) {
  const [runtime] = useState(() => createWorkspaceRuntime(config, transport))
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const detach = runtime.attach()
    let mounted = true
    void runtime.whenReady().then(() => {
      if (mounted) setReady(true)
    })
    return () => {
      mounted = false
      detach()
    }
  }, [runtime])
  return (
    <WorkspaceContext.Provider value={runtime}>
      {ready ? (
        children
      ) : (
        <main className="workspace-loading" role="status">
          Restoring workspace…
        </main>
      )}
    </WorkspaceContext.Provider>
  )
}
