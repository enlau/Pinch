import { useStore } from 'zustand'
import { NavLink, Outlet, Link } from 'react-router-dom'
import {
  Braces,
  ChevronDown,
  Server,
  Terminal,
  ArrowUpRight,
  PanelLeft,
  LogOut,
} from 'lucide-react'
import { AppShell } from '@/components/layout/AppShell'
import { Sidebar } from '@/components/layout/Sidebar'
import { useWorkspaceRuntime } from '@/features/workspace/ui/workspace-context'
import { SidebarWorkspaceNavigation } from '@/features/workspace/ui/SidebarWorkspaceNavigation'
import { useAuthStore } from '@/features/auth/model/useAuthStore'
import { authSession } from '@/features/auth/model/auth-session'

export function RootLayout() {
  const runtime = useWorkspaceRuntime()
  const { config, workspaceStore, persistence } = runtime
  const sidebarOpen = useStore(workspaceStore, (s) => s.layout.sidebarOpen)
  const setSidebarOpen = useStore(workspaceStore, (s) => s.setSidebarOpen)
  const savingEnabled = useStore(persistence.store, (s) => s.enabled)
  const user = useAuthStore((s) => s.user)
  const collectionsStatus = useAuthStore((s) => s.collectionsStatus)
  const signOut = async () => {
    const saved = await runtime.saveCoordinator.flush()
    if (!saved) {
      persistence.store.setState({
        notice:
          'Your latest changes could not reach the server. Retry sign out when the connection is restored.',
      })
      return
    }
    const response = await runtime.authApi.logout()
    if (!response.ok) {
      persistence.store.setState({
        notice: 'The server could not end this session. Retry sign out.',
      })
      return
    }
    authSession.clear()
    runtime.auth.clear()
    runtime.resetSessionData()
    useAuthStore.getState().signOut()
  }
  return (
    <AppShell
      header={
        <>
          <Link to="/workspace" className="brand">
            <span className="brand-icon">
              <Braces size={21} strokeWidth={1.8} />
            </span>
            Pinch <span className="brand-tag">LOCAL</span>
          </Link>
          <button
            className="sidebar-toggle"
            aria-label="Toggle collections sidebar"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(!sidebarOpen)}
          >
            <PanelLeft size={17} />
          </button>
          <nav aria-label="Main navigation" className="top-nav">
            <NavLink to="/workspace">Workspace</NavLink>
            <NavLink to="/environments">Environments</NavLink>
          </nav>
          <Link to="/environments" className="server-link">
            <Server size={14} />
            <span>Local API</span>
            <ArrowUpRight size={13} />
          </Link>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-xs text-muted hover:border-subtle hover:text-ink"
            onClick={signOut}
            aria-label="Sign out"
            title={`Sign out ${user?.email ?? ''}`}
          >
            <LogOut size={13} />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </>
      }
      sidebar={
        sidebarOpen && (
          <Sidebar>
            <div className="workspace-identity">
              <span className="workspace-avatar">P</span>
              <div>
                <strong>{user?.name ?? 'Personal workspace'}</strong>
                <span>{user?.email ?? 'Connected session'}</span>
              </div>
              <ChevronDown size={13} className="text-muted" />
            </div>
            {collectionsStatus === 'loading' && (
              <p className="mx-4 mb-3 text-xs text-muted" role="status">
                Loading saved collections…
              </p>
            )}
            {collectionsStatus === 'error' && (
              <p
                className="mx-4 mb-3 rounded-md border border-warning/40 bg-warning/5 p-2 text-xs text-warning"
                role="status"
              >
                Saved collections could not be loaded. Refresh to retry.
              </p>
            )}
            <SidebarWorkspaceNavigation />
            <div className="sidebar-bottom">
              <span className="small-label">MADE FOR YOUR FLOW</span>
              <p>Build. Send. Understand.</p>
              <span>One workspace for your APIs.</span>
            </div>
          </Sidebar>
        )
      }
      footer={
        <>
          <span>
            <span className="status-dot" />
            Signed in <span className="footer-divider">/</span>{' '}
            {savingEnabled ? 'Draft persistence enabled' : 'Drafts stay in this window'}
          </span>
          <span className="footer-api" title={config.configuredApiBaseUrl}>
            <Terminal size={12} />
            {config.targetOrigin}
          </span>
        </>
      }
    >
      <Outlet />
    </AppShell>
  )
}
