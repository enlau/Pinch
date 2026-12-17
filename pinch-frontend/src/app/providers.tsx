import type { ReactNode } from 'react'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { WorkspaceProvider } from '@/features/workspace/ui/WorkspaceProvider'
import { AuthGate } from '@/features/workspace/ui/AuthGate'
import type { AppConfig } from '@/shared/config/env'

export function AppProviders({ config, children }: { config: AppConfig; children: ReactNode }) {
  return (
    <ErrorBoundary>
      <WorkspaceProvider config={config}>
        <AuthGate>{children}</AuthGate>
      </WorkspaceProvider>
    </ErrorBoundary>
  )
}
