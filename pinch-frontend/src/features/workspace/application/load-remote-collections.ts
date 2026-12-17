import {
  createRequestDraft,
  createTextRow,
  type MultipartRow,
  type RequestDraft,
  type TextRow,
} from '@/features/requests/model/request'
import { isRecord } from '@/shared/lib/result'
import type { WorkspaceSummary } from '@/shared/api/backend/workspaces'
import type { CollectionNode } from '../model/collection-store'
import type { RemoteSavedRequest } from './saved-request-repository'
import type { createCollectionRepository } from './collection-repository'
import type { createSavedRequestRepository } from './saved-request-repository'
import type { createWorkspaceApi } from '@/shared/api/backend/workspaces'

type WorkspaceApi = ReturnType<typeof createWorkspaceApi>
type CollectionRepository = ReturnType<typeof createCollectionRepository>
type SavedRequestRepository = ReturnType<typeof createSavedRequestRepository>

function textRows(value: unknown): TextRow[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.name !== 'string' || typeof entry.value !== 'string')
      return []
    return [
      {
        ...createTextRow(),
        name: entry.name,
        value: entry.value,
        enabled: entry.enabled !== false,
      },
    ]
  })
}

function toDraft(item: RemoteSavedRequest): RequestDraft {
  const draft = createRequestDraft(null)
  draft.method = item.method
  draft.url = item.url
  const definition = item.definition
  if (!definition) return draft
  draft.headers = textRows(definition.headers)
  draft.query = textRows(definition.query_params)
  if (isRecord(definition.options) && typeof definition.options.timeout_ms === 'number')
    draft.timeoutMs = definition.options.timeout_ms
  const body = definition.body
  if (!isRecord(body) || typeof body.mode !== 'string') return draft
  if (body.mode === 'json' && typeof body.text === 'string') {
    draft.activeBodyKind = 'json'
    draft.bodyDrafts.json.text = body.text
  } else if (body.mode === 'raw' && typeof body.text === 'string') {
    draft.activeBodyKind = 'text'
    draft.bodyDrafts.text.text = body.text
    if (typeof body.media_type === 'string') draft.bodyDrafts.text.mediaType = body.media_type
  } else if (body.mode === 'urlencoded') {
    draft.activeBodyKind = 'urlencoded'
    draft.bodyDrafts.urlencoded.rows = textRows(body.fields)
  } else if (body.mode === 'multipart' && Array.isArray(body.parts)) {
    draft.activeBodyKind = 'multipart'
    draft.bodyDrafts.multipart.rows = body.parts.flatMap((part): MultipartRow[] => {
      if (!isRecord(part) || typeof part.name !== 'string') return []
      if (typeof part.value === 'string')
        return [{ ...createTextRow(), kind: 'text' as const, name: part.name, value: part.value }]
      if (typeof part.filename === 'string')
        return [
          {
            id: crypto.randomUUID(),
            kind: 'file' as const,
            name: part.name,
            filename: part.filename,
            fileRef: null,
            enabled: false,
          },
        ]
      return []
    })
  } else if (body.mode === 'binary') {
    draft.activeBodyKind = 'binary'
    if (typeof body.media_type === 'string') draft.bodyDrafts.binary.mediaType = body.media_type
  }
  return draft
}

async function pages<T>(
  read: (
    cursor?: string,
  ) => Promise<{ ok: boolean; value?: { data: { items: T[]; nextCursor: string | null } } }>,
  signal: AbortSignal,
): Promise<T[]> {
  const items: T[] = []
  let cursor: string | undefined
  do {
    signal.throwIfAborted()
    const result = await read(cursor)
    if (!result.ok || !result.value) throw new Error('Could not load your saved collections.')
    items.push(...result.value.data.items)
    cursor = result.value.data.nextCursor ?? undefined
    if (items.length > 1000) throw new Error('Collection limit exceeded.')
  } while (cursor)
  return items
}

export async function loadRemoteCollections(
  workspaceApi: WorkspaceApi,
  collections: CollectionRepository,
  requests: SavedRequestRepository,
  signal: AbortSignal,
): Promise<{ rootIds: string[]; nodes: Record<string, CollectionNode> }> {
  const workspaces = await pages<WorkspaceSummary>(
    (cursor) => workspaceApi.list(signal, cursor),
    signal,
  )
  const nodes: Record<string, CollectionNode> = {}
  const rootIds: string[] = []
  for (const workspace of workspaces) {
    const folderIds: string[] = []
    rootIds.push(workspace.id)
    nodes[workspace.id] = {
      id: workspace.id,
      kind: 'folder',
      name: workspace.name,
      parentId: null,
      childIds: folderIds,
      expanded: true,
    }
    const entries = await pages((cursor) => collections.list(workspace.id, cursor, signal), signal)
    for (const collection of entries) {
      const childIds: string[] = []
      folderIds.push(collection.id)
      nodes[collection.id] = {
        id: collection.id,
        kind: 'folder',
        name: collection.name,
        parentId: workspace.id,
        childIds,
        expanded: true,
      }
      const summaries = await pages(
        (cursor) => requests.list(workspace.id, collection.id, cursor, signal),
        signal,
      )
      for (let start = 0; start < summaries.length; start += 4) {
        const details = await Promise.all(
          summaries.slice(start, start + 4).map(async (summary) => {
            const result = await requests.show(workspace.id, collection.id, summary.id, signal)
            if (!result.ok) throw new Error('Could not load a saved request.')
            return result.value.data
          }),
        )
        for (const detail of details) {
          childIds.push(detail.id)
          nodes[detail.id] = {
            id: detail.id,
            kind: 'request',
            name: detail.name,
            parentId: collection.id,
            draft: toDraft(detail),
          }
        }
      }
    }
  }
  if (Object.keys(nodes).length > 1000) throw new Error('Collection limit exceeded.')
  return { rootIds, nodes }
}
