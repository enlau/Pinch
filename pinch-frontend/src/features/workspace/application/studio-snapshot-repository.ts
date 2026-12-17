import type { JsonClient } from '@/shared/api/contracts'
import { isRecord } from '@/shared/lib/result'
import { snapshotSchema, type WorkspaceSnapshot } from '../persistence/schema'

function decodeSnapshotResponse(value: unknown): {
  snapshot: WorkspaceSnapshot | null
  revision: number
} {
  if (!isRecord(value) || !isRecord(value.data) || !Number.isSafeInteger(value.data.revision))
    throw new Error('Invalid studio snapshot response')
  const snapshot = value.data.snapshot === null ? null : snapshotSchema.parse(value.data.snapshot)
  return { snapshot, revision: value.data.revision as number }
}

function decodeRevision(value: unknown): number {
  if (!isRecord(value) || !isRecord(value.data) || !Number.isSafeInteger(value.data.revision))
    throw new Error('Invalid studio revision')
  return value.data.revision as number
}

export function createStudioSnapshotRepository(client: JsonClient) {
  return {
    load: () => client.request('studio/snapshot', decodeSnapshotResponse),
    save: (snapshot: WorkspaceSnapshot, revision: number) =>
      client.request('studio/snapshot', decodeRevision, {
        method: 'PUT',
        headers: { 'If-Match': `"${revision}"` },
        body: { snapshot },
      }),
  }
}
