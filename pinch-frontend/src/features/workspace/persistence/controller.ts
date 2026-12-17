import { createStore } from 'zustand/vanilla'
import type { SnapshotRepository } from '@/shared/storage/indexed-db'
import type { DraftSession, OpenDraftSession } from '@/shared/storage/browser-session'
import type { RecoveryJournal } from '@/shared/storage/recovery-journal'
import { decodeSnapshot } from './migrations'
import type { WorkspaceSnapshot } from './schema'
export type PersistencePhase = 'off' | 'restoring' | 'saving' | 'saved' | 'error'
export interface PersistenceState {
  enabled: boolean
  phase: PersistencePhase
  notice: string | null
  available: boolean
}
export interface PersistenceHost {
  snapshot(): string
  restore(snapshot: WorkspaceSnapshot): void
  reset(): void
}
export function createPersistenceController(
  host: PersistenceHost,
  repository: SnapshotRepository,
  openSession: OpenDraftSession,
  journal: RecoveryJournal,
) {
  const store = createStore<PersistenceState>(() => ({
    enabled: false,
    phase: 'off',
    notice: null,
    available: false,
  }))
  let session: DraftSession | null = null
  let disposed = false
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let writes = Promise.resolve()
  let starting: Promise<void> | null = null
  const error = (notice: string) => store.setState({ phase: 'error', notice })
  const enqueue = (task: () => Promise<void>) => {
    writes = writes
      .then(task)
      .catch(() =>
        error('Draft storage is unavailable or full. Your open requests are still editable.'),
      )
    return writes
  }
  const save = () => {
    clearTimeout(timer)
    if (disposed || !session || !store.getState().enabled) return writes
    let value: string
    try {
      value = host.snapshot()
    } catch {
      error('This workspace cannot be saved. Check draft sizes and configuration.')
      return writes
    }
    const key = session.key
    const savedRevision = revision
    try {
      journal.write(key, value)
    } catch {
      // IndexedDB remains the primary store when local recovery storage is unavailable.
    }
    store.setState({ phase: 'saving' })
    return enqueue(async () => {
      await repository.write(key, value)
      try {
        if (journal.read(key) === value) journal.remove(key)
      } catch {
        // The committed IndexedDB snapshot remains authoritative.
      }
      if (!disposed && store.getState().enabled && revision === savedRevision)
        store.setState({ phase: 'saved' })
    })
  }
  const initialize = async () => {
    const before = revision
    try {
      const current = await openSession()
      if (disposed) {
        current.release()
        return
      }
      session = current
      if (!current.enabled) {
        store.setState({ available: true })
        return
      }
      store.setState({ phase: 'restoring' })
      let recovery: string | undefined
      try {
        recovery = journal.read(current.restoreKey)
      } catch {
        recovery = undefined
      }
      let stored: unknown
      try {
        stored = await repository.read(current.restoreKey)
      } catch {
        if (recovery === undefined) throw new Error('Draft snapshot unavailable')
      }
      if (disposed) return
      if (revision !== before) {
        current.setEnabled(false)
        store.setState({
          enabled: false,
          phase: 'off',
          available: true,
          notice:
            'Saved drafts were not restored because you started editing. Saving is off to protect the earlier snapshot.',
        })
        return
      }
      let raw: string | undefined
      let snapshot: WorkspaceSnapshot | undefined
      for (const candidate of [recovery, stored]) {
        if (typeof candidate !== 'string') continue
        try {
          snapshot = decodeSnapshot(candidate)
          raw = candidate
          break
        } catch {
          continue
        }
      }
      if (raw !== undefined && snapshot) {
        try {
          host.restore(snapshot)
        } catch {
          host.reset()
          current.setEnabled(false)
          store.setState({
            enabled: false,
            phase: 'error',
            available: true,
            notice:
              'Saved drafts are invalid or use an unsupported version. An empty workspace was opened.',
          })
          return
        }
      } else if (recovery !== undefined || stored !== undefined) {
        host.reset()
        current.setEnabled(false)
        store.setState({
          enabled: false,
          phase: 'error',
          available: true,
          notice:
            'Saved drafts are invalid or use an unsupported version. An empty workspace was opened.',
        })
        return
      }
      store.setState({
        enabled: true,
        phase: 'saved',
        available: true,
        notice:
          raw === undefined
            ? 'No saved drafts were found. A new workspace was opened.'
            : 'Drafts restored. Secret fields are cleared; files must be selected again.',
      })
      if (raw === undefined || raw === recovery || current.key !== current.restoreKey) await save()
    } catch {
      if (!disposed)
        store.setState({
          enabled: false,
          phase: 'error',
          available: false,
          notice:
            'Draft persistence is unavailable in this browser. You can continue editing in memory.',
        })
    }
  }
  return {
    store,
    start() {
      starting ??= initialize()
      return starting
    },
    changed() {
      revision++
      if (!disposed && store.getState().enabled) {
        clearTimeout(timer)
        store.setState({ phase: 'saving' })
        timer = setTimeout(() => {
          void save()
        }, 300)
      }
    },
    async setEnabled(enabled: boolean) {
      if (!session || disposed || !store.getState().available) {
        error('Draft storage is not ready. Continue editing or reload to retry.')
        return
      }
      clearTimeout(timer)
      try {
        session.setEnabled(enabled)
      } catch {
        error('The browser could not save your persistence preference.')
        return
      }
      store.setState({ enabled, phase: enabled ? 'saving' : 'off', notice: null })
      if (enabled) await save()
      else {
        const key = session.key
        try {
          journal.remove(key)
        } catch {
          // IndexedDB deletion still proceeds.
        }
        await enqueue(() => repository.remove(key))
      }
    },
    flush: save,
    dismissNotice() {
      store.setState({ notice: null })
    },
    async dispose() {
      const pendingSave = save()
      disposed = true
      clearTimeout(timer)
      await pendingSave
      await writes
      session?.release()
      session = null
    },
  }
}
