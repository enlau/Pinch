import type { JsonClient } from '@/shared/api/contracts'
import { isRecord } from '@/shared/lib/result'

export interface RemoteCollection {
  id: string
  name: string
  position: number
}

function decodePage(value: unknown): { items: RemoteCollection[]; nextCursor: string | null } {
  if (!isRecord(value) || !Array.isArray(value.data) || !isRecord(value.meta))
    throw new Error('Invalid collection page')
  const cursor = value.meta.next_cursor
  if (cursor !== null && typeof cursor !== 'string') throw new Error('Invalid collection cursor')
  const items = value.data.map((item: unknown): RemoteCollection => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.position !== 'number'
    )
      throw new Error('Invalid collection')
    return { id: item.id, name: item.name, position: item.position }
  })
  return { items, nextCursor: cursor }
}

export function createCollectionRepository(client: JsonClient) {
  let userId: string | null = null
  let session = new AbortController()
  return {
    bindUser(nextUserId: string | null) {
      if (userId === nextUserId) return
      session.abort()
      session = new AbortController()
      userId = nextUserId
    },
    list: (workspaceId: string, cursor?: string, signal?: AbortSignal) =>
      client.request(
        `workspaces/${encodeURIComponent(workspaceId)}/collections?per_page=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        decodePage,
        { signal: signal ? AbortSignal.any([signal, session.signal]) : session.signal },
      ),
  }
}
