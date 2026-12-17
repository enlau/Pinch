import { snapshotSchema, type WorkspaceSnapshot } from '../persistence/schema'
import type { createStudioSnapshotRepository } from './studio-snapshot-repository'

type Repository = ReturnType<typeof createStudioSnapshotRepository>
interface PendingSnapshot {
  baseRevision: number
  snapshot: WorkspaceSnapshot
  lastSent: WorkspaceSnapshot | null
}

function browserSessionKey(): string {
  try {
    const preference: unknown = JSON.parse(
      sessionStorage.getItem('pinch:workspace-session:v2') ?? 'null',
    )
    if (
      typeof preference === 'object' &&
      preference !== null &&
      'key' in preference &&
      typeof preference.key === 'string'
    )
      return preference.key
    const key = sessionStorage.getItem('pinch:studio-session:v1') ?? crypto.randomUUID()
    sessionStorage.setItem('pinch:studio-session:v1', key)
    return key
  } catch {
    return 'unavailable'
  }
}

const pendingKey = (userId: string) => `pinch:studio-pending:v1:${userId}:${browserSessionKey()}`
const equal = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

function readPending(userId: string): PendingSnapshot | null {
  try {
    const raw = localStorage.getItem(pendingKey(userId))
    if (!raw) return null
    const pending: unknown = JSON.parse(raw)
    if (
      typeof pending !== 'object' ||
      pending === null ||
      !('baseRevision' in pending) ||
      !Number.isSafeInteger(pending.baseRevision) ||
      !('snapshot' in pending) ||
      !('lastSent' in pending)
    )
      return null
    return {
      baseRevision: pending.baseRevision as number,
      snapshot: snapshotSchema.parse(pending.snapshot),
      lastSent: pending.lastSent === null ? null : snapshotSchema.parse(pending.lastSent),
    }
  } catch {
    return null
  }
}

export function createSaveCoordinator(
  repository: Repository,
  snapshot: () => WorkspaceSnapshot,
  onFailure: (message: string) => void = () => {},
) {
  let userId: string | null = null
  let revision = 0
  let changed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let activeFlush: { generation: number; promise: Promise<boolean> } | null = null
  let generation = 0
  let lastSent: WorkspaceSnapshot | null = null
  let retryDelay = 1000
  const recordPending = (value: WorkspaceSnapshot) => {
    if (!userId) return
    try {
      localStorage.setItem(
        pendingKey(userId),
        JSON.stringify({ baseRevision: revision, snapshot: value, lastSent }),
      )
    } catch {
      // IndexedDB still holds the browser draft if local storage is unavailable.
    }
  }
  const clearPending = () => {
    if (!userId) return
    try {
      localStorage.removeItem(pendingKey(userId))
    } catch {
      /* No local storage access. */
    }
  }
  const flush = (): Promise<boolean> => {
    clearTimeout(timer)
    if (!userId) return Promise.resolve(true)
    if (activeFlush?.generation === generation) return activeFlush.promise
    const currentGeneration = generation
    const work = async (): Promise<boolean> => {
      while (userId && changed && currentGeneration === generation) {
        changed = false
        let value: WorkspaceSnapshot
        try {
          value = snapshot()
        } catch {
          changed = true
          return false
        }
        lastSent = value
        recordPending(value)
        const result = await repository.save(value, revision)
        if (currentGeneration !== generation) return false
        if (!result.ok) {
          changed = true
          if (result.error.kind === 'http' && result.error.status === 412) {
            onFailure(
              'Another session changed this workspace. Your unsaved local copy is retained in this browser. Reload to inspect the server version.',
            )
          } else if (result.error.kind !== 'http' || ![401, 419].includes(result.error.status)) {
            onFailure(
              'The server could not save this workspace. Your local copy is retained; saving will retry.',
            )
            const delay = retryDelay
            retryDelay = Math.min(retryDelay * 2, 30_000)
            timer = setTimeout(() => {
              void flush()
            }, delay)
          }
          return false
        }
        revision = result.value.data
        retryDelay = 1000
        lastSent = null
        if (changed) {
          try {
            recordPending(snapshot())
          } catch {
            /* The next change can retry. */
          }
        } else {
          clearPending()
        }
      }
      return currentGeneration === generation
    }
    const promise = work().finally(() => {
      if (activeFlush?.promise === promise) activeFlush = null
    })
    activeFlush = { generation: currentGeneration, promise }
    return promise
  }
  return {
    bind(
      nextUserId: string,
      serverRevision: number,
      serverSnapshot: WorkspaceSnapshot | null,
    ): WorkspaceSnapshot | null {
      clearTimeout(timer)
      generation++
      userId = nextUserId
      revision = serverRevision
      changed = false
      lastSent = null
      retryDelay = 1000
      const pending = readPending(nextUserId)
      if (!pending) return null
      if (equal(pending.snapshot, serverSnapshot)) {
        clearPending()
        return null
      }
      if (
        pending.baseRevision === serverRevision ||
        (pending.baseRevision + 1 === serverRevision && equal(pending.lastSent, serverSnapshot))
      ) {
        changed = true
        return pending.snapshot
      }
      onFailure(
        'This browser has local edits from an older server revision. They remain stored here; the server version was loaded to prevent overwriting another session.',
      )
      return null
    },
    unbind() {
      clearTimeout(timer)
      generation++
      userId = null
      changed = false
      lastSent = null
      retryDelay = 1000
    },
    changed() {
      if (!userId) return
      changed = true
      try {
        recordPending(snapshot())
      } catch {
        /* The debounce will retry serialization. */
      }
      clearTimeout(timer)
      timer = setTimeout(() => {
        void flush()
      }, 350)
    },
    flush,
  }
}
