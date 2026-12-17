import type { JsonClient } from '@/shared/api/contracts'
import { isRecord } from '@/shared/lib/result'
import type { AuthUser } from '../model/useAuthStore'

function decodeUser(value: unknown): AuthUser {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.email !== 'string'
  )
    throw new Error('Invalid user profile')
  return { id: value.id, name: value.name, email: value.email }
}

function decodeSession(value: unknown): { user: AuthUser; token?: string } {
  if (!isRecord(value) || !isRecord(value.data)) throw new Error('Invalid authenticated session')
  return {
    user: decodeUser(value.data.user),
    ...(typeof value.data.token === 'string' ? { token: value.data.token } : {}),
  }
}

function decodeProfile(value: unknown): AuthUser {
  if (!isRecord(value)) throw new Error('Invalid profile response')
  return decodeUser(value.data)
}

export function createAuthApi(client: JsonClient, initializeCsrf: () => Promise<void>) {
  return {
    register: async (name: string, email: string, password: string, draftSnapshot?: unknown) => {
      await initializeCsrf()
      return client.request('auth/register', decodeSession, {
        method: 'POST',
        body: {
          name,
          email,
          password,
          ...(draftSnapshot === undefined ? {} : { draft_snapshot: draftSnapshot }),
        },
      })
    },
    login: async (email: string, password: string) => {
      await initializeCsrf()
      return client.request('auth/login', decodeSession, {
        method: 'POST',
        body: { email, password },
      })
    },
    me: () => client.request('auth/me', decodeProfile),
    logout: () => client.request('auth/logout', () => undefined, { method: 'POST' }),
  }
}
