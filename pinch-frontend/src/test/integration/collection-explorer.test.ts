import { expect, it } from 'vitest'
import { activeTab, testRuntime } from '@/test/fixtures/runtime'

it('keeps nested collection drafts isolated and reuses an opened request tab', () => {
  const runtime = testRuntime()
  const source = activeTab(runtime)
  source.getState().setUrl('/posts/1')
  runtime.updateSuggestedTabName(source.getState().id)
  const rootId = runtime.collectionStore.getState().createFolder(null, 'API')!
  const folderId = runtime.collectionStore.getState().createFolder(rootId, 'Posts')!
  const requestId = runtime.collectionStore
    .getState()
    .addRequest(folderId, source.getState().name, source.getState().draft)!
  source.getState().setUrl('/changed')
  const openedId = runtime.openCollectionRequest(requestId)!
  expect(runtime.tabStores.get(openedId)?.getState().requestId).toBe(requestId)
  expect(runtime.tabStores.get(openedId)?.getState().draft.url).toBe('/posts/1')
  expect(runtime.tabStores.get(openedId)?.getState().name).toBe('GET - posts/1')
  expect(runtime.collectionStore.getState().nodes[requestId]).toMatchObject({
    kind: 'request',
    draft: { url: '/posts/1' },
  })
  runtime.tabStores.get(openedId)?.getState().setUrl('/edited-copy')
  expect(runtime.openCollectionRequest(requestId)).toBe(openedId)
  expect(runtime.workspaceStore.getState().tabIds).toHaveLength(2)
  expect(runtime.tabStores.get(openedId)?.getState().draft.url).toBe('/edited-copy')
  runtime.collectionStore.getState().toggleFolder(folderId)
  expect(runtime.collectionStore.getState().nodes[folderId]).toMatchObject({ expanded: false })
  runtime.closeTab(openedId)
  expect(runtime.openCollectionRequest(requestId)).not.toBe(openedId)
})

it('keeps an opened request tab and its collection node name synchronized', () => {
  const runtime = testRuntime()
  const folderId = runtime.collectionStore.getState().createFolder(null, 'API')!
  const requestId = runtime.collectionStore
    .getState()
    .addRequest(folderId, 'Original', activeTab(runtime).getState().draft)!
  const tabId = runtime.openCollectionRequest(requestId)!

  runtime.updateTabName(tabId, 'From tab')
  expect(runtime.collectionStore.getState().nodes[requestId]?.name).toBe('From tab')

  runtime.collectionStore.getState().renameNode(requestId, 'From tree')
  expect(runtime.tabStores.get(tabId)?.getState()).toMatchObject({
    name: 'From tree',
    requestId,
  })
  expect(runtime.workspaceStore.getState().tabIds).toHaveLength(2)
})

it('retains a saved request file while its source tab closes', () => {
  const runtime = testRuntime()
  const source = activeTab(runtime)
  const fileRef = runtime.files.add(new File(['content'], 'upload.txt'))
  source.getState().setBodyDraft({
    kind: 'binary',
    fileRef,
    filename: 'upload.txt',
    mediaType: 'text/plain',
  })
  const folderId = runtime.collectionStore.getState().createFolder(null, 'Uploads')!
  runtime.collectionStore.getState().addRequest(folderId, 'Upload', source.getState().draft)
  runtime.closeTab(source.getState().id)
  expect(runtime.files.get(fileRef)?.name).toBe('upload.txt')
})
