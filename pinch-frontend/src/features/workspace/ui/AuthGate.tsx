import { useEffect, useState, type ReactNode } from 'react'
import { useAuthStore, type AuthUser } from '@/features/auth/model/useAuthStore'
import { authSession } from '@/features/auth/model/auth-session'
import { useWorkspaceRuntime } from '@/features/workspace/ui/workspace-context'
import { AuthModal } from '@/features/auth/ui/AuthModal'

export function AuthGate({ children }: { children: ReactNode }) {
  const runtime = useWorkspaceRuntime()
  const status = useAuthStore((state) => state.status)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let mounted = true
    const token = authSession.read()
    const previousUserId = authSession.readUser()
    if (token) {
      try {
        runtime.auth.setToken(token)
      } catch {
        authSession.clear()
      }
    }
    void runtime.authApi.me().then((result) => {
      if (!mounted) return
      if (!result.ok) {
        if (previousUserId) runtime.resetSessionData()
        runtime.auth.clear()
        authSession.clear()
        useAuthStore.getState().signOut()
        setReady(true)
        return
      }
      useAuthStore.getState().setAuthenticated(result.value.data)
      authSession.writeUser(result.value.data.id)
      useAuthStore.getState().setCollectionsStatus('loading')
      void runtime.hydratePersonalWorkspace(result.value.data.id).then((loaded) => {
        if (mounted && useAuthStore.getState().isAuthenticated) {
          useAuthStore.getState().setCollectionsStatus(loaded ? 'ready' : 'error')
          setReady(true)
        }
      })
    })
    return () => {
      mounted = false
    }
  }, [runtime])

  const authenticated = (user: AuthUser, token?: string) => {
    setReady(false)
    runtime.resetSessionData()
    if (token) {
      runtime.auth.setToken(token)
      authSession.write(token)
    } else {
      runtime.auth.clear()
      authSession.clear()
    }
    useAuthStore.getState().setAuthenticated(user)
    authSession.writeUser(user.id)
    useAuthStore.getState().setCollectionsStatus('loading')
    void runtime.hydratePersonalWorkspace(user.id).then((loaded) => {
      if (useAuthStore.getState().isAuthenticated) {
        useAuthStore.getState().setCollectionsStatus(loaded ? 'ready' : 'error')
        setReady(true)
      }
    })
  }

  if (!ready || status === 'restoring')
    return (
      <main className="workspace-loading" role="status">
        Restoring your session…
      </main>
    )
  if (status !== 'authenticated')
    return (
      <AuthModal
        api={runtime.authApi}
        onAuthenticated={authenticated}
        draftSnapshot={runtime.snapshotForRegistration}
      />
    )
  return children
}
