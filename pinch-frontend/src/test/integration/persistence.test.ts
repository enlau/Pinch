import { afterEach, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { createIndexedDbRepository, type SnapshotRepository } from '@/shared/storage/indexed-db'
import type { DraftSession } from '@/shared/storage/browser-session'
import type { RecoveryJournal } from '@/shared/storage/recovery-journal'
import { serializeSnapshot } from '@/features/workspace/persistence/serialize'
import { decodeSnapshot } from '@/features/workspace/persistence/migrations'
import { createTextRow } from '@/features/requests/model/request'
import { testRuntime, activeTab } from '@/test/fixtures/runtime'
function storage(initial?: unknown, enabled = false) {
  const values = new Map<string, unknown>(initial === undefined ? [] : [['session', initial]])
  const repository: SnapshotRepository = {
    read: vi.fn(async (key) => values.get(key)),
    write: vi.fn(async (key, value) => {
      values.set(key, value)
    }),
    remove: vi.fn(async (key) => {
      values.delete(key)
    }),
  }
  const session: DraftSession = {
    key: 'session',
    restoreKey: 'session',
    enabled,
    setEnabled: vi.fn(),
    release: vi.fn(),
  }
  return { values, repository, session, openSession: async () => session }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('versioned workspace snapshots', () => {
  it('does not write drafts until explicitly enabled; debounces and clears snapshots on opt-out', async () => {
    vi.useFakeTimers()
    const fixture = storage(),
      runtime = testRuntime(fixture)
    await runtime.persistence.start()
    activeTab(runtime).getState().setUrl('/private')
    await vi.advanceTimersByTimeAsync(500)
    expect(fixture.repository.write).not.toHaveBeenCalled()
    await runtime.persistence.setEnabled(true)
    expect(fixture.repository.write).toHaveBeenCalledTimes(1)
    activeTab(runtime).getState().setUrl('/one')
    activeTab(runtime).getState().setUrl('/two')
    await vi.advanceTimersByTimeAsync(301)
    expect(fixture.repository.write).toHaveBeenCalledTimes(2)
    await runtime.persistence.setEnabled(false)
    expect(fixture.values.has('session')).toBe(false)
    await runtime.persistence.dispose()
  })
  it('round-trips tab order, active ID, all body drafts and layout with no execution state', async () => {
    const fixture = storage(),
      runtime = testRuntime(fixture)
    await runtime.persistence.start()
    const first = activeTab(runtime)
    first.getState().setBodyDraft({ kind: 'json', text: '{"ok":true}' })
    first.getState().setBodyKind('text')
    const second = runtime.duplicateTab(first.getState().id)!
    runtime.moveTab(second, -1)
    runtime.workspaceStore.getState().setSplitRatio(0.7)
    runtime.workspaceStore.getState().setSidebarOpen(false)
    await runtime.persistence.setEnabled(true)
    const restored = testRuntime(storage(fixture.values.get('session'), true))
    await restored.persistence.start()
    expect(restored.workspaceStore.getState()).toMatchObject({
      tabIds: [second, first.getState().id],
      activeTabId: second,
      layout: { splitRatio: 0.7, sidebarOpen: false },
    })
    expect(activeTab(restored).getState().draft.bodyDrafts.json.text).toBe('{"ok":true}')
    expect(activeTab(restored).getState().draft.activeBodyKind).toBe('text')
    expect(activeTab(restored).getState().execution.phase).toBe('idle')
    expect(activeTab(restored).getState().history).toEqual([])
    await runtime.persistence.dispose()
    await restored.persistence.dispose()
  })
  it('restores suggested and manually named tabs without losing their naming mode', async () => {
    const fixture = storage(),
      runtime = testRuntime(fixture)
    await runtime.persistence.start()
    const first = activeTab(runtime)
    first.getState().setUrl('/posts/1')
    runtime.updateSuggestedTabName(first.getState().id)
    const secondId = runtime.createTab()!
    runtime.updateTabName(secondId, 'My custom label')
    await runtime.persistence.setEnabled(true)
    const restored = testRuntime(storage(fixture.values.get('session'), true))
    await restored.persistence.start()
    expect(restored.tabStores.get(first.getState().id)?.getState()).toMatchObject({
      name: 'GET - posts/1',
      hasCustomName: false,
    })
    expect(restored.tabStores.get(secondId)?.getState()).toMatchObject({
      name: 'My custom label',
      hasCustomName: true,
    })
    await runtime.persistence.dispose()
    await restored.persistence.dispose()
  })
  it('automatically saves tabs, collection names, and environments as one linked snapshot', async () => {
    vi.useFakeTimers()
    const fixture = storage(undefined, true)
    const runtime = testRuntime(fixture)
    await runtime.persistence.start()
    const folderId = runtime.collectionStore.getState().createFolder(null, 'API')!
    const requestId = runtime.collectionStore
      .getState()
      .addRequest(folderId, 'Original', activeTab(runtime).getState().draft)!
    const tabId = runtime.openCollectionRequest(requestId)!
    runtime.updateTabName(tabId, 'Linked request')
    runtime.tabStores.get(tabId)?.getState().setUrl('/updated')
    const extraId = runtime.createTab()!
    runtime.closeTab(extraId)
    await vi.advanceTimersByTimeAsync(301)

    const encoded = String(fixture.values.get('session'))
    const snapshot = decodeSnapshot(encoded)
    expect(snapshot.version).toBe(2)
    expect(snapshot.tabs.find((tab) => tab.id === tabId)).toMatchObject({
      name: 'Linked request',
      requestId,
      draft: { url: '/updated' },
    })
    if (snapshot.version === 2)
      expect(snapshot.collections?.nodes[requestId]?.name).toBe('Linked request')
    expect(snapshot.tabs.some((tab) => tab.id === extraId)).toBe(false)

    const restored = testRuntime(storage(encoded, true))
    await restored.persistence.start()
    expect(restored.tabStores.get(tabId)?.getState().requestId).toBe(requestId)
    restored.collectionStore.getState().renameNode(requestId, 'Renamed after restore')
    expect(restored.tabStores.get(tabId)?.getState().name).toBe('Renamed after restore')
    await runtime.persistence.dispose()
    await restored.persistence.dispose()
  })
  it('recovers a pending IndexedDB write from the synchronous browser journal', async () => {
    const fixture = storage(undefined, true)
    const values = new Map<string, string>()
    const journal: RecoveryJournal = {
      read: (key) => values.get(key),
      write: (key, snapshot) => {
        values.set(key, snapshot)
      },
      remove: (key) => {
        values.delete(key)
      },
    }
    const runtime = testRuntime({ ...fixture, recoveryJournal: journal })
    await runtime.persistence.start()
    const previous = String(fixture.values.get('session'))
    let completeWrite: (() => void) | undefined
    fixture.repository.write = vi.fn(
      async (key, snapshot) =>
        new Promise<void>((resolve) => {
          completeWrite = () => {
            fixture.values.set(key, snapshot)
            resolve()
          }
        }),
    )
    activeTab(runtime).getState().setUrl('/latest')
    const pending = runtime.persistence.flush()
    expect(values.get('session')).toContain('/latest')
    expect(fixture.values.get('session')).toBe(previous)

    const restored = testRuntime({ ...storage(previous, true), recoveryJournal: journal })
    await restored.persistence.start()
    expect(activeTab(restored).getState().draft.url).toBe('/latest')
    await Promise.resolve()
    expect(completeWrite).toBeTypeOf('function')
    completeWrite?.()
    await pending
    fixture.repository.write = async (key, snapshot) => {
      fixture.values.set(key, snapshot)
    }
    await runtime.persistence.dispose()
    await restored.persistence.dispose()
  })
  it('restores old title-only snapshots as custom names', async () => {
    const original = testRuntime()
    const tab = activeTab(original)
    original.updateTabName(tab.getState().id, 'Legacy label')
    const legacy = JSON.parse(
      serializeSnapshot(original.workspaceStore.getState(), original.tabStores),
    ) as { tabs: { name?: string; hasCustomName?: boolean }[] }
    delete legacy.tabs[0]?.name
    delete legacy.tabs[0]?.hasCustomName
    const restored = testRuntime(storage(JSON.stringify(legacy), true))
    await restored.persistence.start()
    expect(activeTab(restored).getState()).toMatchObject({
      name: 'Legacy label',
      hasCustomName: true,
    })
    await restored.persistence.dispose()
  })
  it('restores collection trees while redacting saved request secrets and file handles', async () => {
    const fixture = storage(),
      runtime = testRuntime(fixture)
    await runtime.persistence.start()
    const tab = activeTab(runtime)
    const headerId = tab.getState().addRow('headers')
    tab.getState().patchRow('headers', headerId, {
      name: 'Authorization',
      value: 'Bearer private-token',
    })
    const fileRef = runtime.files.add(new File(['private-file'], 'payload.txt'))
    tab.getState().setBodyDraft({
      kind: 'binary',
      fileRef,
      filename: 'payload.txt',
      mediaType: 'text/plain',
    })
    const folderId = runtime.collectionStore.getState().createFolder(null, 'Saved')!
    const requestId = runtime.collectionStore
      .getState()
      .addRequest(folderId, 'Protected request', tab.getState().draft)!
    await runtime.persistence.setEnabled(true)
    const encoded = String(fixture.values.get('session'))
    expect(encoded).not.toContain('private-token')
    expect(encoded).not.toContain(fileRef)
    const restored = testRuntime(storage(encoded, true))
    await restored.persistence.start()
    expect(restored.collectionStore.getState().rootIds).toEqual([folderId])
    expect(restored.collectionStore.getState().nodes[requestId]).toMatchObject({
      kind: 'request',
      draft: {
        headers: [{ value: '', enabled: false, secret: true }],
        bodyDrafts: { binary: { fileRef: null, filename: 'payload.txt' } },
      },
    })
    await runtime.persistence.dispose()
    await restored.persistence.dispose()
  })
  it('redacts secret rows and auth headers while retaining file reselection metadata', () => {
    const runtime = testRuntime(),
      tab = activeTab(runtime)
    const header = tab.getState().addRow('headers')
    tab
      .getState()
      .patchRow('headers', header, { name: 'Authorization', value: 'Bearer confidential' })
    const variable = tab.getState().addRow('overrides')
    tab
      .getState()
      .patchRow('overrides', variable, { name: 'password', value: 'supersecret', secret: true })
    const ref = runtime.files.add(new File(['file-contents'], 'document.txt'))
    tab.getState().setBodyDraft({
      kind: 'binary',
      filename: 'document.txt',
      fileRef: ref,
      mediaType: 'text/plain',
    })
    tab.getState().setBodyDraft({
      kind: 'multipart',
      rows: [{ ...createTextRow(), kind: 'text', value: 'multipart-secret', secret: true }],
    })
    runtime.auth.setToken('session-only-token')
    const encoded = serializeSnapshot(runtime.workspaceStore.getState(), runtime.tabStores)
    for (const secret of [
      'confidential',
      'supersecret',
      ref,
      'file-contents',
      'multipart-secret',
      'session-only-token',
      'execution',
      'history',
    ])
      expect(encoded).not.toContain(secret)
    const snapshot = decodeSnapshot(encoded)
    expect(snapshot.tabs[0]?.draft.bodyDrafts.binary).toMatchObject({
      fileRef: null,
      filename: 'document.txt',
    })
    expect(snapshot.tabs[0]?.draft.headers[0]).toMatchObject({
      enabled: false,
      value: '',
      secret: true,
    })
    expect(tab.getState().draft.headers[0]?.value).toBe('Bearer confidential')
  })
  it.each(['{broken', '{"version":99}', '{"version":1,"tabs":[]}'])(
    'recovers malformed or unsupported snapshots to a visible empty state',
    async (raw) => {
      const runtime = testRuntime(storage(raw, true))
      await runtime.persistence.start()
      expect(runtime.workspaceStore.getState().tabIds).toEqual([])
      expect(runtime.persistence.store.getState()).toMatchObject({ enabled: false, phase: 'error' })
      expect(runtime.persistence.store.getState().notice).toContain('empty workspace')
      await runtime.persistence.dispose()
    },
  )
  it('rejects duplicate tab IDs, dangling selections and out-of-bounds layout values', () => {
    const runtime = testRuntime()
    const original = JSON.parse(
      serializeSnapshot(runtime.workspaceStore.getState(), runtime.tabStores),
    ) as Record<string, unknown>
    expect(() => decodeSnapshot(JSON.stringify({ ...original, activeTabId: 'missing' }))).toThrow()
    expect(() =>
      decodeSnapshot(JSON.stringify({ ...original, layout: { splitRatio: 2, sidebarOpen: true } })),
    ).toThrow()
    const first = (original.tabs as unknown[])[0]
    expect(() => decodeSnapshot(JSON.stringify({ ...original, tabs: [first, first] }))).toThrow()
  })
  it('rejects a saved tab whose linked collection request is missing', () => {
    const runtime = testRuntime()
    const original = JSON.parse(
      serializeSnapshot(
        runtime.workspaceStore.getState(),
        runtime.tabStores,
        runtime.environmentStore.getState(),
        runtime.collectionStore.getState(),
      ),
    ) as { tabs: { requestId: string | null }[] }
    original.tabs[0]!.requestId = 'missing-request'
    expect(() => decodeSnapshot(JSON.stringify(original))).toThrow()
  })
  it('keeps editing operational when storage reads or writes are denied', async () => {
    const fixture = storage()
    fixture.repository.write = vi.fn(async () => {
      throw new Error('QuotaExceededError')
    })
    const runtime = testRuntime(fixture)
    await runtime.persistence.start()
    await runtime.persistence.setEnabled(true)
    activeTab(runtime).getState().setUrl('/still-editable')
    expect(activeTab(runtime).getState().draft.url).toBe('/still-editable')
    expect(runtime.persistence.store.getState().phase).toBe('saving')
    await runtime.persistence.flush()
    expect(runtime.persistence.store.getState().phase).toBe('error')
    await runtime.persistence.dispose()
    const denied = testRuntime({
      openSession: async () => {
        throw new Error('SecurityError')
      },
    })
    await denied.persistence.start()
    expect(denied.persistence.store.getState().available).toBe(false)
    expect(denied.createTab()).not.toBeNull()
    await denied.persistence.dispose()
  })
  it('never overwrites edits made while asynchronous restoration is pending', async () => {
    const old = testRuntime()
    activeTab(old).getState().setUrl('/old')
    const snapshot = serializeSnapshot(old.workspaceStore.getState(), old.tabStores)
    const fixture = storage(snapshot, true)
    let resolveRead: (value: unknown) => void = () => undefined
    fixture.repository.read = () =>
      new Promise((resolve) => {
        resolveRead = resolve
      })
    const runtime = testRuntime(fixture)
    const start = runtime.persistence.start()
    await Promise.resolve()
    activeTab(runtime).getState().setUrl('/fresh-edit')
    resolveRead(snapshot)
    await start
    expect(activeTab(runtime).getState().draft.url).toBe('/fresh-edit')
    expect(runtime.persistence.store.getState().enabled).toBe(false)
    expect(fixture.repository.write).not.toHaveBeenCalled()
    await runtime.persistence.dispose()
  })
  it('commits writes and deletions through IndexedDB transactions', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    const repository = createIndexedDbRepository()
    await repository.write('one', 'first')
    await repository.write('two', 'second')
    expect(await repository.read('one')).toBe('first')
    await repository.remove('one')
    expect(await repository.read('one')).toBeUndefined()
    expect(await repository.read('two')).toBe('second')
  })

  it('migrates a saved draft from the previous browser database and removes both copies on opt-out', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    const open = indexedDB.open('requestcraft-drafts', 1)
    const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onupgradeneeded = () => open.result.createObjectStore('snapshots')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    await new Promise<void>((resolve, reject) => {
      const transaction = legacy.transaction('snapshots', 'readwrite')
      transaction.objectStore('snapshots').put('saved-before-renaming', 'session')
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
    })
    legacy.close()

    const repository = createIndexedDbRepository()
    expect(await repository.read('session')).toBe('saved-before-renaming')

    const migrated = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('pinch-drafts', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const copy = await new Promise<unknown>((resolve, reject) => {
      const transaction = migrated.transaction('snapshots', 'readonly')
      const request = transaction.objectStore('snapshots').get('session')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    migrated.close()
    expect(copy).toBe('saved-before-renaming')

    await repository.remove('session')
    expect(await repository.read('session')).toBeUndefined()
  })
})

it('does not report an old write as saved when newer edits are pending', async () => {
  vi.useFakeTimers()
  const fixture = storage()
  let finishWrite: () => void = () => undefined
  fixture.repository.write = async () =>
    new Promise<void>((resolve) => {
      finishWrite = resolve
    })
  const runtime = testRuntime(fixture)
  await runtime.persistence.start()
  const enabled = runtime.persistence.setEnabled(true)
  await Promise.resolve()
  activeTab(runtime).getState().setUrl('/newer-edit')
  finishWrite()
  await enabled
  expect(runtime.persistence.store.getState().phase).toBe('saving')
  await runtime.persistence.setEnabled(false)
  await runtime.persistence.dispose()
})

it('serializes opt-out deletion after an outstanding write so the draft cannot reappear', async () => {
  const fixture = storage()
  let finishWrite: () => void = () => undefined
  fixture.repository.write = async (key, value) =>
    new Promise<void>((resolve) => {
      finishWrite = () => {
        fixture.values.set(key, value)
        resolve()
      }
    })
  const runtime = testRuntime(fixture)
  await runtime.persistence.start()
  const enabled = runtime.persistence.setEnabled(true)
  await Promise.resolve()
  const disabled = runtime.persistence.setEnabled(false)
  finishWrite()
  await enabled
  await disabled
  expect(fixture.values.has('session')).toBe(false)
  expect(runtime.persistence.store.getState()).toMatchObject({ enabled: false, phase: 'off' })
  await runtime.persistence.dispose()
})

it('ignores late restoration after disposal and releases the browser session lease', async () => {
  const old = testRuntime()
  const snapshot = serializeSnapshot(old.workspaceStore.getState(), old.tabStores)
  const fixture = storage(snapshot, true)
  let finishRead: (value: unknown) => void = () => undefined
  fixture.repository.read = async () =>
    new Promise((resolve) => {
      finishRead = resolve
    })
  const runtime = testRuntime(fixture)
  const initialId = activeTab(runtime).getState().id
  const starting = runtime.persistence.start()
  await Promise.resolve()
  await runtime.persistence.dispose()
  finishRead(snapshot)
  await starting
  expect(activeTab(runtime).getState().id).toBe(initialId)
  expect(fixture.session.release).toHaveBeenCalledOnce()
})
