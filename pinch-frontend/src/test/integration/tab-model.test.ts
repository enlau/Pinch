import { describe, expect, it, vi } from 'vitest'
import { createRequestDraft, createTextRow } from '@/features/requests/model/request'
import { createTabStore } from '@/features/tabs/model/create-tab-store'
import { selectDirty } from '@/features/tabs/model/tab-selectors'
import { testRuntime, activeTab } from '@/test/fixtures/runtime'

describe('independent tab drafts and lifecycle', () => {
  it('deep-copies caller seeds and every body mode for each store', () => {
    const draft = createRequestDraft()
    draft.headers.push({ ...createTextRow(), name: 'X-Test', value: 'one' })
    draft.bodyDrafts.urlencoded.rows.push(createTextRow())
    const seed = {
      title: 'Seed',
      draft,
      cleanRevision: 0,
      view: { section: 'query' as const, scrollTop: 0 },
    }
    const a = createTabStore('a', seed),
      b = createTabStore('b', seed)
    draft.headers[0]!.value = 'caller mutation'
    a.getState().patchRow('headers', a.getState().draft.headers[0]!.id, { value: 'A' })
    expect(b.getState().draft.headers[0]?.value).toBe('one')
    expect(a.getState().draft.bodyDrafts.urlencoded.rows).not.toBe(
      b.getState().draft.bodyDrafts.urlencoded.rows,
    )
    const body = { kind: 'json' as const, text: '{"a":1}' }
    a.getState().setBodyDraft(body)
    body.text = 'caller mutation'
    expect(a.getState().draft.bodyDrafts.json.text).toBe('{"a":1}')
  })
  it('preserves inactive body drafts, stable row IDs, and only revises real edits', () => {
    const store = createTabStore('a')
    const id = store.getState().addRow('headers')
    const second = store.getState().addRow('headers')
    store.getState().patchRow('headers', id, { name: 'X-First' })
    store.getState().removeRow('headers', id)
    expect(store.getState().draft.headers[0]?.id).toBe(second)
    store.getState().setBodyDraft({ kind: 'json', text: '{"saved":true}' })
    store.getState().setBodyKind('json')
    store.getState().setBodyKind('text')
    expect(store.getState().draft.bodyDrafts.json.text).toBe('{"saved":true}')
    const revision = store.getState().draft.revision
    store.getState().setSection('settings')
    store.getState().setScrollTop(10)
    store.getState().setUrl('')
    expect(store.getState().draft.revision).toBe(revision)
    expect(selectDirty(store.getState())).toBe(true)
  })
  it('suggests URL labels until a tab is explicitly named', () => {
    const runtime = testRuntime()
    const tab = activeTab(runtime)
    const id = tab.getState().id
    expect(tab.getState().name).toBe('Untitled Request')
    tab.getState().setUrl('https://example.com/posts/1?token=hidden')
    runtime.updateSuggestedTabName(id)
    expect(tab.getState().name).toBe('GET - posts/1')
    expect(selectDirty(tab.getState())).toBe(true)
    tab.getState().setMethod('POST')
    runtime.updateSuggestedTabName(id)
    expect(tab.getState().name).toBe('POST - posts/1')
    runtime.updateTabName(id, 'My request')
    tab.getState().setUrl('https://example.com/users/2')
    runtime.updateSuggestedTabName(id)
    expect(tab.getState().name).toBe('My request')
    expect(tab.getState().hasCustomName).toBe(true)
    runtime.updateTabName('missing', 'ignored')
    expect(tab.getState().name).toBe('My request')
  })
  it('names a tab after a successful request compilation', async () => {
    const runtime = testRuntime({ outboundFetch: async () => new Response('ok') })
    const tab = activeTab(runtime)
    tab.getState().setUrl('/posts/1')
    const execution = runtime.send(tab.getState().id)
    expect(tab.getState().name).toBe('GET - posts/1')
    expect(execution).not.toBeNull()
    await vi.waitFor(() => expect(tab.getState().execution.phase).toBe('complete'))
  })
  it('renames an untouched tab when HTTP completion arrives without revising request history', async () => {
    let finishFetch: (response: Response) => void = () => undefined
    const runtime = testRuntime({
      outboundFetch: () =>
        new Promise<Response>((resolve) => {
          finishFetch = resolve
        }),
    })
    const tab = activeTab(runtime)
    const id = tab.getState().id
    tab.getState().setUrl('/comments')
    const revision = tab.getState().draft.revision
    runtime.send(id)
    await vi.waitFor(() => expect(tab.getState().execution.phase).toBe('sending'))
    tab.setState({ name: 'Untitled Request', title: 'Untitled Request' })
    finishFetch(new Response('ok'))
    await vi.waitFor(() => expect(tab.getState().execution.phase).toBe('complete'))
    expect(tab.getState().name).toBe('GET - comments')
    expect(tab.getState().draft.revision).toBe(revision)
    expect(tab.getState().history).toHaveLength(1)
    expect(tab.getState().history[0]?.draftRevision).toBe(revision)
    runtime.updateTabName(id, 'Pinned name')
    runtime.send(id)
    await vi.waitFor(() => expect(tab.getState().execution.phase).toBe('sending'))
    finishFetch(new Response('ok'))
    await vi.waitFor(() => expect(tab.getState().history).toHaveLength(2))
    expect(tab.getState().name).toBe('Pinned name')
  })
  it('duplicates complete drafts with fresh row identities and no execution/history', () => {
    const runtime = testRuntime()
    const a = activeTab(runtime)
    const row = a.getState().addRow('headers')
    a.getState().patchRow('headers', row, { value: 'A' })
    a.getState().setBodyDraft({ kind: 'multipart', rows: [{ ...createTextRow(), kind: 'text' }] })
    a.setState({ execution: { phase: 'sending', runId: 'old' }, lastResponseRef: 'old' })
    const id = runtime.duplicateTab(a.getState().id)!
    const b = runtime.tabStores.get(id)!
    expect(b.getState().draft.headers[0]?.id).not.toBe(row)
    expect(b.getState().draft.bodyDrafts.multipart.rows[0]?.id).not.toBe(
      a.getState().draft.bodyDrafts.multipart.rows[0]?.id,
    )
    b.getState().patchRow('headers', b.getState().draft.headers[0]!.id, { value: 'B' })
    expect(a.getState().draft.headers[0]?.value).toBe('A')
    expect(b.getState().execution.phase).toBe('idle')
    expect(b.getState().history).toEqual([])
    expect(b.getState().lastResponseRef).toBeNull()
    expect(selectDirty(b.getState())).toBe(true)
  })
  it('selects right neighbor, then left, then the empty workspace', () => {
    const runtime = testRuntime()
    const a = activeTab(runtime).getState().id
    const b = runtime.createTab()!,
      c = runtime.createTab()!
    runtime.workspaceStore.getState().activateTab(b)
    runtime.closeTab(b)
    expect(runtime.workspaceStore.getState().activeTabId).toBe(c)
    runtime.closeTab(c)
    expect(runtime.workspaceStore.getState().activeTabId).toBe(a)
    runtime.closeTab(a)
    expect(runtime.workspaceStore.getState()).toMatchObject({ tabIds: [], activeTabId: null })
    expect(runtime.tabStores.size).toBe(0)
  })
  it('reorders without recreating stores or moving the active selection', () => {
    const runtime = testRuntime()
    const a = activeTab(runtime)
    const b = runtime.createTab()!,
      c = runtime.createTab()!
    runtime.reorderTab(c, a.getState().id)
    expect(runtime.workspaceStore.getState().tabIds).toEqual([c, a.getState().id, b])
    runtime.moveTab(c, 1)
    expect(runtime.workspaceStore.getState().tabIds).toEqual([a.getState().id, c, b])
    expect(runtime.tabStores.get(a.getState().id)).toBe(a)
    runtime.closeTab(b)
    expect(runtime.workspaceStore.getState().activeTabId).toBe(c)
    runtime.reorderTab('missing', c)
    expect(runtime.workspaceStore.getState().tabIds).toHaveLength(2)
  })
  it('retains duplicated immutable file handles until their last owner closes', () => {
    const runtime = testRuntime()
    const a = activeTab(runtime)
    const fileRef = runtime.files.add(new File(['data'], 'test.txt'))
    a.getState().setBodyDraft({
      kind: 'binary',
      fileRef,
      filename: 'test.txt',
      mediaType: 'text/plain',
    })
    const b = runtime.duplicateTab(a.getState().id)!
    runtime.closeTab(a.getState().id)
    expect(runtime.files.get(fileRef)?.name).toBe('test.txt')
    runtime.closeTab(b)
    expect(runtime.files.size()).toBe(0)
  })
  it('keeps environment selections tab-local and clamps layout changes', () => {
    const runtime = testRuntime()
    const a = activeTab(runtime)
    runtime.createTab()
    const b = activeTab(runtime)
    a.getState().setEnvironment(null)
    expect(b.getState().draft.environmentId).toBe('local')
    runtime.workspaceStore.getState().setSplitRatio(5)
    expect(runtime.workspaceStore.getState().layout.splitRatio).toBe(0.8)
    runtime.workspaceStore.getState().setSplitRatio(Number.NaN)
    expect(runtime.workspaceStore.getState().layout.splitRatio).toBe(0.8)
  })
})
