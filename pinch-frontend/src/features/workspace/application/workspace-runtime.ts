import {
  createJsonInspector,
  type WorkerFactory,
} from '@/features/responses/application/json-inspector'
import { compileRequest, previewRequestUrl } from '@/features/requests/compiler/compile-request'
import { executeNative } from '@/features/requests/transport/native-executor'
import { createResponseRepository } from '@/features/responses/application/response-repository'
import { createTabStore, type TabStore } from '@/features/tabs/model/create-tab-store'
import { createCollectionStore } from '../model/collection-store'
import { completedTabName, suggestedTabName } from '@/features/tabs/model/tab-name'
import type { TabSeed } from '@/features/tabs/model/types'
import { createRequestDraft, duplicateDraft } from '@/features/requests/model/request'
import { createEnvironmentStore } from '@/features/variables/model/environment-store'
import { createTokenAuth } from '@/shared/api/backend/auth'
import { createJsonClient } from '@/shared/api/backend/json-client'
import { createWorkspaceApi } from '@/shared/api/backend/workspaces'
import { createAuthApi } from '@/features/auth/application/auth-api'
import { authSession } from '@/features/auth/model/auth-session'
import { useAuthStore } from '@/features/auth/model/useAuthStore'
import { createFetchTransport } from '@/shared/api/fetch-transport'
import type { Transport } from '@/shared/api/contracts'
import type { AppConfig } from '@/shared/config/env'
import { limits } from '@/shared/config/limits'
import { createIndexedDbRepository, type SnapshotRepository } from '@/shared/storage/indexed-db'
import { createLocalRecoveryJournal, type RecoveryJournal } from '@/shared/storage/recovery-journal'
import { openBrowserDraftSession, type OpenDraftSession } from '@/shared/storage/browser-session'
import { createWorkspaceStore } from '../model/workspace-store'
import { createPersistenceController } from '../persistence/controller'
import { serializeSnapshot } from '../persistence/serialize'
import { snapshotSchema, type WorkspaceSnapshot } from '../persistence/schema'
import { createFileRegistry } from './file-registry'
import { createExecutionScheduler } from './execution-scheduler'
import { createCollectionRepository } from './collection-repository'
import { createSavedRequestRepository } from './saved-request-repository'
import { loadRemoteCollections } from './load-remote-collections'
import { createStudioSnapshotRepository } from './studio-snapshot-repository'
import { createSaveCoordinator } from './save-coordinator'

export interface RuntimeOptions {
  workerFactory?: WorkerFactory
  outboundFetch?: typeof fetch
  repository?: SnapshotRepository
  openSession?: OpenDraftSession
  recoveryJournal?: RecoveryJournal
}
export function createWorkspaceRuntime(
  config: AppConfig,
  transport: Transport = createFetchTransport(),
  options: RuntimeOptions = {},
) {
  const workspaceStore = createWorkspaceStore()
  const environmentStore = createEnvironmentStore(config.targetOrigin)
  const collectionStore = createCollectionStore()
  const tabStores = new Map<string, TabStore>()
  const collectionTabIds = new Map<string, string>()
  const subscriptions = new Map<string, () => void>()
  const files = createFileRegistry()
  const inspector = createJsonInspector((runId, metrics) => {
    for (const store of tabStores.values()) {
      if (store.getState().history.some((run) => run.runId === runId)) {
        store.setState((state) => ({
          history: state.history.map((run) =>
            run.runId === runId ? { ...run, metrics: { ...run.metrics, ...metrics } } : run,
          ),
        }))
        break
      }
    }
  }, options.workerFactory)
  const responses = createResponseRepository(undefined, (runId) => inspector.release(runId))
  const auth = createTokenAuth()
  const client = createJsonClient(config, auth, transport, () => {
    if (!useAuthStore.getState().isAuthenticated) return
    authSession.clear()
    auth.clear()
    useAuthStore.getState().signOut()
    resetSessionData()
  })
  const api = createWorkspaceApi(client)
  const authApi = createAuthApi(client, async () => {
    const csrfUrl = new URL('/sanctum/csrf-cookie', config.apiBaseUrl)
    const response = await transport(csrfUrl, {
      method: 'GET',
      credentials: 'include',
      redirect: 'error',
      headers: { Accept: 'application/json' },
    })
    if (!response.ok || !response.value.ok)
      throw new Error('Could not initialize the secure session.')
  })
  const collectionRepository = createCollectionRepository(client)
  const savedRequestRepository = createSavedRequestRepository(client)
  const unsubscribeAuth = useAuthStore.subscribe((next, previous) => {
    if (next.user?.id === previous.user?.id) return
    collectionRepository.bindUser(next.user?.id ?? null)
    savedRequestRepository.bindUser(next.user?.id ?? null)
    saveCoordinator.unbind()
  })
  const studioRepository = createStudioSnapshotRepository(client)
  const currentSnapshot = () =>
    snapshotSchema.parse(
      JSON.parse(
        serializeSnapshot(
          workspaceStore.getState(),
          tabStores,
          environmentStore.getState(),
          collectionStore.getState(),
        ),
      ),
    )
  const saveCoordinator = createSaveCoordinator(studioRepository, currentSnapshot, (notice) =>
    persistence.store.setState({ notice }),
  )
  let remoteLoad: AbortController | null = null
  const collectFiles = () =>
    files.collect(
      [...tabStores.values()]
        .map((store) => store.getState().draft)
        .concat(
          executions.retainedDrafts(),
          Object.values(collectionStore.getState().nodes).flatMap((node) =>
            node.kind === 'request' ? [node.draft] : [],
          ),
        ),
    )
  const executions = createExecutionScheduler(
    tabStores,
    () => environmentStore.getState(),
    collectFiles,
    4,
    (snapshot) => {
      const state = tabStores.get(snapshot.tabId)?.getState()
      if (!state || !['Untitled Request', ''].includes(state.name)) return
      const name = completedTabName(
        snapshot.draft.method,
        snapshot.displayUrl || snapshot.draft.url,
        config.apiBaseUrl,
      )
      state.updateTabName(snapshot.tabId, name, true)
    },
  )
  const persistence = createPersistenceController(
    {
      snapshot: () =>
        serializeSnapshot(
          workspaceStore.getState(),
          tabStores,
          environmentStore.getState(),
          collectionStore.getState(),
        ),
      restore,
      reset: () =>
        restore({
          version: 1,
          tabs: [],
          activeTabId: null,
          layout: { splitRatio: 0.55, sidebarOpen: true },
        }),
    },
    options.repository ?? createIndexedDbRepository(),
    options.openSession ?? openBrowserDraftSession,
    options.recoveryJournal ?? createLocalRecoveryJournal(),
  )
  const unsubscribeEnvironments = environmentStore.subscribe(() => {
    persistence.changed()
    saveCoordinator.changed()
  })
  const unsubscribeWorkspace = workspaceStore.subscribe(() => {
    persistence.changed()
    saveCoordinator.changed()
  })
  const unsubscribeCollections = collectionStore.subscribe((next, previous) => {
    for (const [requestId, tabId] of collectionTabIds) {
      const node = next.nodes[requestId]
      if (node?.kind === 'request' && node.name !== previous.nodes[requestId]?.name)
        tabStores.get(tabId)?.getState().applyCollectionName(node.name)
    }
    persistence.changed()
    saveCoordinator.changed()
    collectFiles()
  })
  function register(id: string, seed?: TabSeed) {
    const store = createTabStore(id, seed, (requestId, name) =>
      collectionStore.getState().renameNode(requestId, name),
    )
    tabStores.set(id, store)
    const requestId = store.getState().requestId
    if (requestId) collectionTabIds.set(requestId, id)
    subscriptions.set(
      id,
      store.subscribe((next, previous) => {
        if (
          next.draft !== previous.draft ||
          next.name !== previous.name ||
          next.requestId !== previous.requestId ||
          next.view !== previous.view
        ) {
          persistence.changed()
          saveCoordinator.changed()
          collectFiles()
        }
      }),
    )
  }
  function restore(snapshot: WorkspaceSnapshot) {
    executions.cancelAll()
    if (snapshot.version === 2) environmentStore.setState(structuredClone(snapshot.catalog))
    collectionStore.setState({
      rootIds: snapshot.version === 2 ? [...(snapshot.collections?.rootIds ?? [])] : [],
      nodes: snapshot.version === 2 ? structuredClone(snapshot.collections?.nodes ?? {}) : {},
    })
    for (const unsubscribe of subscriptions.values()) unsubscribe()
    subscriptions.clear()
    tabStores.clear()
    collectionTabIds.clear()
    files.clear()
    responses.clear()
    inspector.clear()
    for (const tab of snapshot.tabs)
      register(tab.id, snapshot.version === 1 ? { ...tab, requestId: null } : tab)
    workspaceStore.setState({
      tabIds: snapshot.tabs.map((t) => t.id),
      activeTabId: snapshot.activeTabId,
      layout: { ...snapshot.layout },
    })
  }
  const createTab = () => {
    if (workspaceStore.getState().tabIds.length >= limits.openTabs) return null
    const id = crypto.randomUUID()
    register(id, {
      title: 'Untitled Request',
      draft: createRequestDraft(environmentStore.getState().defaultId),
      cleanRevision: 0,
      view: { section: 'query', scrollTop: 0 },
    })
    workspaceStore.setState((s) => ({ tabIds: [...s.tabIds, id], activeTabId: id }))
    return id
  }
  createTab()
  function resetSessionData(): void {
    saveCoordinator.unbind()
    remoteLoad?.abort()
    restore({
      version: 2,
      tabs: [],
      activeTabId: null,
      layout: { splitRatio: 0.55, sidebarOpen: true },
      catalog: (() => {
        const fresh = createEnvironmentStore(config.targetOrigin).getState()
        return {
          ...fresh,
          globals: [...fresh.globals],
          environments: fresh.environments.map((environment) => ({
            ...environment,
            variables: [...environment.variables],
          })),
        }
      })(),
      collections: { rootIds: [], nodes: {} },
    })
    createTab()
    void persistence.flush()
  }
  let mounts = 0
  let started = false
  let disposed = false
  let initialization: Promise<void> | null = null
  const flushOnHide = () => {
    if (document.visibilityState === 'hidden') void persistence.flush()
  }
  const flushOnPageHide = () => {
    void persistence.flush()
  }
  return {
    config,
    workspaceStore,
    environmentStore,
    collectionStore,
    tabStores,
    auth,
    api,
    authApi,
    collectionRepository,
    savedRequestRepository,
    saveCoordinator,
    snapshotForRegistration: currentSnapshot,
    files,
    executions,
    responses,
    inspector,
    whenReady() {
      initialization ??= persistence.start()
      return initialization
    },
    updateTabName(tabId: string, name: string) {
      tabStores.get(tabId)?.getState().updateTabName(tabId, name)
    },
    updateSuggestedTabName(tabId: string) {
      const state = tabStores.get(tabId)?.getState()
      if (!state || state.hasCustomName) return
      const url = previewRequestUrl(state.draft, environmentStore.getState(), config.apiBaseUrl)
      if (url) state.setSuggestedName(suggestedTabName(state.draft.method, url))
      else if (!state.draft.url.trim()) state.setSuggestedName('Untitled Request')
    },
    send(tabId: string) {
      const store = tabStores.get(tabId)
      if (!store) return null
      const draft = structuredClone(store.getState().draft)
      const catalog = structuredClone(environmentStore.getState())
      const compileStart = performance.now()
      const compiled = compileRequest(draft, catalog, config.apiBaseUrl, files.get)
      const compileMs = performance.now() - compileStart
      store.setState({ diagnostics: compiled.ok ? [] : compiled.diagnostics })
      if (!compiled.ok) return null
      store.getState().setSuggestedName(suggestedTabName(draft.method, compiled.request.previewUrl))
      const previous = store.getState().execution
      if ('runId' in previous) inspector.release(previous.runId)
      const runId = crypto.randomUUID()
      const snapshot = {
        tabId,
        runId,
        draft,
        environmentRevision: catalog.revision,
        environmentCatalog: catalog,
        compileMs,
        resolvedUrl: compiled.request.url,
        displayUrl: compiled.request.previewUrl,
      }
      return executions.execute(
        tabId,
        async (_, context) =>
          executeNative(
            compiled.request,
            context,
            {
              begin: (response) => {
                if (tabStores.has(tabId)) responses.begin(runId, tabId, response)
              },
              append: (bytes) => responses.append(runId, bytes),
              finish: (failure) => responses.finish(runId, failure),
            },
            options.outboundFetch,
          ),
        snapshot,
      )
    },
    persistence,
    resetSessionData,
    async hydratePersonalWorkspace(userId: string): Promise<boolean> {
      const loaded = await studioRepository.load()
      if (!loaded.ok) {
        resetSessionData()
        return false
      }
      resetSessionData()
      if (loaded.value.data.snapshot) {
        restore(loaded.value.data.snapshot)
        const pending = saveCoordinator.bind(
          userId,
          loaded.value.data.revision,
          loaded.value.data.snapshot,
        )
        if (pending) {
          restore(pending)
          return saveCoordinator.flush()
        }
        return true
      }
      const hasRemoteCollections = await this.loadPersonalCollections()
      if (!hasRemoteCollections) return false
      const pending = saveCoordinator.bind(userId, loaded.value.data.revision, null)
      if (pending) restore(pending)
      saveCoordinator.changed()
      return saveCoordinator.flush()
    },
    async loadPersonalCollections(): Promise<boolean> {
      remoteLoad?.abort()
      const controller = new AbortController()
      remoteLoad = controller
      try {
        const tree = await loadRemoteCollections(
          api,
          collectionRepository,
          savedRequestRepository,
          controller.signal,
        )
        if (controller.signal.aborted) return false
        const local = collectionStore.getState()
        const nodes = { ...tree.nodes, ...local.nodes }
        for (const [id, remote] of Object.entries(tree.nodes)) {
          const existing = local.nodes[id]
          if (remote.kind === 'folder' && existing?.kind === 'folder')
            nodes[id] = {
              ...remote,
              ...existing,
              childIds: [...new Set([...remote.childIds, ...existing.childIds])],
            }
        }
        const merged = { rootIds: [...new Set([...tree.rootIds, ...local.rootIds])], nodes }
        for (const [requestId, tabId] of collectionTabIds) {
          if (merged.nodes[requestId]?.kind !== 'request') {
            tabStores.get(tabId)?.setState({ requestId: null })
            collectionTabIds.delete(requestId)
          }
        }
        collectionStore.setState(merged)
        return true
      } catch {
        return false
      }
    },
    createTab,
    openCollectionRequest(requestId: string) {
      const request = collectionStore.getState().nodes[requestId]
      if (request?.kind !== 'request') return null
      const existingId = collectionTabIds.get(requestId)
      if (existingId && tabStores.has(existingId)) {
        workspaceStore.getState().activateTab(existingId)
        return existingId
      }
      if (workspaceStore.getState().tabIds.length >= limits.openTabs) return null
      const id = crypto.randomUUID()
      register(id, {
        title: request.name,
        hasCustomName: true,
        requestId,
        draft: duplicateDraft(request.draft),
        cleanRevision: 0,
        view: { section: 'query', scrollTop: 0 },
      })
      workspaceStore.setState((state) => ({ tabIds: [...state.tabIds, id], activeTabId: id }))
      return id
    },
    duplicateTab(id: string) {
      const source = tabStores.get(id)?.getState()
      const state = workspaceStore.getState()
      if (!source || state.tabIds.length >= limits.openTabs) return null
      const nextId = crypto.randomUUID()
      register(nextId, {
        title: `${source.name} copy`.slice(0, 120),
        hasCustomName: true,
        draft: duplicateDraft(source.draft),
        cleanRevision: -1,
        view: { ...source.view },
      })
      const tabIds = [...state.tabIds]
      tabIds.splice(tabIds.indexOf(id) + 1, 0, nextId)
      workspaceStore.setState({ tabIds, activeTabId: nextId })
      return nextId
    },
    closeTab(id: string) {
      const state = workspaceStore.getState()
      const index = state.tabIds.indexOf(id)
      if (index < 0) return
      executions.cancel(id)
      responses.deleteTab(id)
      subscriptions.get(id)?.()
      subscriptions.delete(id)
      tabStores.delete(id)
      for (const [requestId, tabId] of collectionTabIds) {
        if (tabId === id) collectionTabIds.delete(requestId)
      }
      const tabIds = state.tabIds.filter((tabId) => tabId !== id)
      const activeTabId =
        state.activeTabId === id ? (tabIds[index] ?? tabIds[index - 1] ?? null) : state.activeTabId
      workspaceStore.setState({ tabIds, activeTabId })
      collectFiles()
    },
    reorderTab(id: string, target: string, position: 'before' | 'after' = 'before') {
      const state = workspaceStore.getState()
      if (id === target || !state.tabIds.includes(id) || !state.tabIds.includes(target)) return
      const tabIds = state.tabIds.filter((value) => value !== id)
      const index = tabIds.indexOf(target) + (position === 'after' ? 1 : 0)
      tabIds.splice(index, 0, id)
      if (tabIds.some((value, i) => value !== state.tabIds[i])) workspaceStore.setState({ tabIds })
    },
    moveTab(id: string, direction: -1 | 1) {
      const state = workspaceStore.getState()
      const index = state.tabIds.indexOf(id)
      const neighbor = state.tabIds[index + direction]
      if (index < 0 || !neighbor) return
      const tabIds = [...state.tabIds]
      tabIds[index] = neighbor
      tabIds[index + direction] = id
      workspaceStore.setState({ tabIds })
    },
    attach() {
      if (disposed) throw new Error('Cannot attach a disposed workspace')
      mounts++
      if (!started) {
        started = true
        initialization = persistence.start()
        document.addEventListener('visibilitychange', flushOnHide)
        window.addEventListener('pagehide', flushOnPageHide)
      }
      return () => {
        mounts--
        // React StrictMode reattaches synchronously; only a genuine unmount disposes the runtime.
        queueMicrotask(() => {
          if (mounts || disposed) return
          disposed = true
          void persistence.dispose()
          executions.cancelAll()
          responses.clear()
          inspector.clear()
          auth.clear()
          files.clear()
          for (const unsubscribe of subscriptions.values()) unsubscribe()
          subscriptions.clear()
          tabStores.clear()
          collectionTabIds.clear()
          unsubscribeWorkspace()
          unsubscribeEnvironments()
          unsubscribeCollections()
          unsubscribeAuth()
          document.removeEventListener('visibilitychange', flushOnHide)
          window.removeEventListener('pagehide', flushOnPageHide)
        })
      }
    },
  }
}
export type WorkspaceRuntime = ReturnType<typeof createWorkspaceRuntime>
