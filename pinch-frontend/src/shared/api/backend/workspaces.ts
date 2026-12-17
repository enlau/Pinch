import { isRecord } from '@/shared/lib/result'
import type { JsonClient } from '../contracts'

// Deliberate UI projection of the Laravel resource, validated at the boundary.
export interface WorkspaceSummary {
  id: string
  name: string
  slug: string
  lockVersion: number
}
export interface WorkspacePage {
  items: WorkspaceSummary[]
  nextCursor: string | null
}

export function decodeWorkspacePage(value: unknown): WorkspacePage {
  if (!isRecord(value) || !Array.isArray(value.data) || !isRecord(value.meta))
    throw new Error('Invalid workspace page')
  const items = value.data.map((item: unknown): WorkspaceSummary => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.slug !== 'string' ||
      typeof item.lock_version !== 'number' ||
      !Number.isSafeInteger(item.lock_version) ||
      item.lock_version < 1
    ) {
      throw new Error('Invalid workspace resource')
    }
    return { id: item.id, name: item.name, slug: item.slug, lockVersion: item.lock_version }
  })
  const cursor = value.meta.next_cursor
  if (cursor !== null && typeof cursor !== 'string') throw new Error('Invalid cursor')
  return { items, nextCursor: cursor }
}

export function createWorkspaceApi(client: JsonClient) {
  return {
    list: (signal?: AbortSignal, cursor?: string) =>
      client.request(
        `workspaces?per_page=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        decodeWorkspacePage,
        signal ? { signal } : {},
      ),
  }
}
