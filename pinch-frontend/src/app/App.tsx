import { HashRouter } from 'react-router-dom'
import { readConfig, type AppConfig } from '@/shared/config/env'
import type { Result } from '@/shared/lib/result'
import { AppProviders } from './providers'
import { AppRoutes } from './router'

export function App({
  configuration = readConfig(),
}: {
  configuration?: Result<AppConfig, string>
}) {
  if (!configuration.ok)
    return (
      <main className="error-page" role="alert">
        <span className="eyebrow">PINCH</span>
        <h1>Check your API configuration</h1>
        <p>{configuration.error}</p>
        <p>
          Update your local environment file and restart the development server, or rebuild for
          deployment.
        </p>
      </main>
    )
  return (
    <AppProviders config={configuration.value}>
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </AppProviders>
  )
}
