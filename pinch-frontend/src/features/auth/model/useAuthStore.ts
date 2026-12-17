import { create } from 'zustand'

export interface AuthUser {
  id: string
  name: string
  email: string
}

type AuthStatus = 'restoring' | 'signedOut' | 'authenticated'

interface AuthState {
  status: AuthStatus
  isAuthenticated: boolean
  user: AuthUser | null
  collectionsStatus: 'idle' | 'loading' | 'ready' | 'error'
  setAuthenticated(user: AuthUser): void
  setCollectionsStatus(status: AuthState['collectionsStatus']): void
  signOut(): void
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'restoring',
  isAuthenticated: false,
  user: null,
  collectionsStatus: 'idle',
  setAuthenticated: (user) => set({ status: 'authenticated', isAuthenticated: true, user }),
  setCollectionsStatus: (collectionsStatus) => set({ collectionsStatus }),
  signOut: () =>
    set({ status: 'signedOut', isAuthenticated: false, user: null, collectionsStatus: 'idle' }),
}))
