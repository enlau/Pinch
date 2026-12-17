import { snapshotSchema, type WorkspaceSnapshot } from './schema'
// V1 restores drafts/layout with the session default catalog; V2 includes non-secret scopes.
// Unknown versions fail closed.
export function decodeSnapshot(raw: unknown): WorkspaceSnapshot {
  if (typeof raw !== 'string' || raw.length > 5_242_880)
    throw new Error('Invalid workspace snapshot size')
  return snapshotSchema.parse(JSON.parse(raw))
}
