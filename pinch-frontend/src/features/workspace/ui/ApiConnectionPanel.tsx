import { useEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useAuthStore } from '@/features/auth/model/useAuthStore'
import { useWorkspaceRuntime } from './workspace-context'

export function ApiConnectionPanel() {
  const { api, config } = useWorkspaceRuntime()
  const user = useAuthStore((state) => state.user)
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('Connection has not been checked.')
  const active = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      active.current?.abort()
    },
    [],
  )

  async function check() {
    if (checking) return
    const controller = new AbortController()
    active.current?.abort()
    active.current = controller
    setChecking(true)
    setMessage('Checking the API…')
    const result = await api.list(controller.signal)
    if (controller.signal.aborted) return
    setChecking(false)
    active.current = null
    if (result.ok)
      setMessage(
        `Connected. ${result.value.data.items.length} workspace(s) available on the first page.`,
      )
    else if (result.error.kind === 'http' && result.error.status === 401)
      setMessage('Your session has expired. Sign out, then sign in again.')
    else setMessage(result.error.message)
  }

  return (
    <section className="settings-card" aria-labelledby="connection-title">
      <div className="card-title">
        <ShieldCheck size={18} />
        <h2 id="connection-title">API connection</h2>
        <span className="badge">Signed in</span>
      </div>
      <p>
        Connected as {user?.email ?? 'your Pinch account'}. Your session is managed from the
        toolbar.
      </p>
      <dl className="config-details">
        <div>
          <dt>Configured base URL</dt>
          <dd>{config.configuredApiBaseUrl}</dd>
        </div>
        <div>
          <dt>Browser destination</dt>
          <dd>{config.apiBaseUrl}</dd>
        </div>
      </dl>
      <div className="connection-form">
        <div className="connection-actions">
          <Button onClick={() => void check()} disabled={checking}>
            {checking ? 'Checking…' : 'Check connection'}
          </Button>
        </div>
        <p className="connection-status" role="status">
          {message}
        </p>
      </div>
    </section>
  )
}
