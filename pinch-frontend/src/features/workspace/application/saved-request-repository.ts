import type { JsonClient } from '@/shared/api/contracts'
import { isRecord } from '@/shared/lib/result'
import { requestMethods, type RequestMethod } from '@/features/requests/model/request'

export interface RemoteSavedRequest {
  id: string
  name: string
  method: RequestMethod
  url: string
  definition: Record<string, unknown> | undefined
}

function decodeItem(value: unknown): RemoteSavedRequest {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string')
    throw new Error('Invalid saved request')
  const definition = isRecord(value.definition) ? value.definition : undefined
  const method = definition?.method ?? value.method
  const url = definition?.url_template ?? value.url_template
  if (!requestMethods.includes(method as RequestMethod) || typeof url !== 'string')
    throw new Error('Invalid saved request definition')
  return { id: value.id, name: value.name, method: method as RequestMethod, url, definition }
}

function decodePage(value: unknown): { items: RemoteSavedRequest[]; nextCursor: string | null } {
  if (!isRecord(value) || !Array.isArray(value.data) || !isRecord(value.meta))
    throw new Error('Invalid saved request page')
  const cursor = value.meta.next_cursor
  if (cursor !== null && typeof cursor !== 'string') throw new Error('Invalid request cursor')
  return { items: value.data.map(decodeItem), nextCursor: cursor }
}

function decodeDetail(value: unknown): RemoteSavedRequest {
  if (!isRecord(value)) throw new Error('Invalid saved request response')
  return decodeItem(value.data)
}

export function createSavedRequestRepository(client: JsonClient) {
  let userId: string | null = null
  let session = new AbortController()
  const scoped = (signal?: AbortSignal) => ({
    signal: signal ? AbortSignal.any([signal, session.signal]) : session.signal,
  })
  return {
    bindUser(nextUserId: string | null) {
      if (userId === nextUserId) return
      session.abort()
      session = new AbortController()
      userId = nextUserId
    },
    list: (workspaceId: string, collectionId: string, cursor?: string, signal?: AbortSignal) =>
      client.request(
        `workspaces/${encodeURIComponent(workspaceId)}/collections/${encodeURIComponent(collectionId)}/requests?per_page=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        decodePage,
        scoped(signal),
      ),
    show: (workspaceId: string, collectionId: string, requestId: string, signal?: AbortSignal) =>
      client.request(
        `workspaces/${encodeURIComponent(workspaceId)}/collections/${encodeURIComponent(collectionId)}/requests/${encodeURIComponent(requestId)}`,
        decodeDetail,
        scoped(signal),
      ),
  }
}
