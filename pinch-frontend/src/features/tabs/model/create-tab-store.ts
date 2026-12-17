import { createStore } from 'zustand/vanilla'
import {
  createRequestDraft,
  createTextRow,
  type RequestDraft,
} from '@/features/requests/model/request'
import type { RequestTabState, TabId, TabSeed } from './types'

export function createTabStore(
  id: TabId,
  seed?: TabSeed,
  onRequestNameChange?: (requestId: string, name: string) => void,
) {
  // A caller's seed is never retained. Each factory invocation owns its entire draft graph.
  const initial: TabSeed = seed
    ? structuredClone(seed)
    : {
        title: 'Untitled Request',
        draft: createRequestDraft(),
        cleanRevision: 0,
        view: { section: 'query' as const, scrollTop: 0 },
      }
  const initialName = initial.name ?? initial.title
  const initialHasCustomName =
    initial.hasCustomName ?? !['Untitled Request', 'Untitled request'].includes(initialName)
  return createStore<RequestTabState>()((set, get) => {
    const edit = (update: (draft: RequestDraft) => RequestDraft) =>
      set((state) => {
        const next = update(state.draft)
        return next === state.draft
          ? state
          : { draft: { ...next, revision: state.draft.revision + 1 } }
      })
    return {
      ...initial,
      id,
      name: initialName,
      hasCustomName: initialHasCustomName,
      requestId: initial.requestId ?? null,
      diagnostics: [],
      execution: { phase: 'idle' },
      history: [],
      liveTiming: null,
      lastResponseRef: null,
      rename: (name) => get().updateTabName(id, name),
      updateTabName: (targetId, value, automatic = false) => {
        if (targetId !== id) return
        const name = value.slice(0, 120) || 'Untitled Request'
        const current = get()
        set((state) =>
          (automatic &&
            state.hasCustomName &&
            state.name !== 'Untitled Request' &&
            state.name !== '') ||
          (name === state.name && (automatic || state.hasCustomName))
            ? state
            : automatic
              ? { name, title: name, hasCustomName: false }
              : {
                  name,
                  title: name,
                  hasCustomName: true,
                  draft: { ...state.draft, revision: state.draft.revision + 1 },
                },
        )
        if (!automatic && current.requestId && get().name !== current.name)
          onRequestNameChange?.(current.requestId, get().name)
      },
      applyCollectionName: (name) =>
        set((state) =>
          state.name === name && state.hasCustomName
            ? state
            : { name, title: name, hasCustomName: true },
        ),
      setSuggestedName: (name) => get().updateTabName(id, name, true),
      setMethod: (method) => edit((d) => (d.method === method ? d : { ...d, method })),
      setUrl: (url) => edit((d) => (d.url === url ? d : { ...d, url })),
      setEnvironment: (environmentId) =>
        edit((d) => (d.environmentId === environmentId ? d : { ...d, environmentId })),
      setCredentials: (credentials) =>
        edit((d) => (d.credentials === credentials ? d : { ...d, credentials })),
      setTimeoutMs: (timeoutMs) => {
        if (Number.isInteger(timeoutMs) && timeoutMs >= 1 && timeoutMs <= 120_000)
          edit((d) => (d.timeoutMs === timeoutMs ? d : { ...d, timeoutMs }))
      },
      addRow(group) {
        const row = createTextRow()
        edit((d) => ({ ...d, [group]: [...d[group], row] }))
        return row.id
      },
      patchRow: (group, id, patch) =>
        edit((d) => {
          const row = d[group].find((r) => r.id === id)
          if (
            !row ||
            Object.entries(patch).every(([key, value]) => row[key as keyof typeof patch] === value)
          )
            return d
          return { ...d, [group]: d[group].map((r) => (r.id === id ? { ...r, ...patch } : r)) }
        }),
      removeRow: (group, id) =>
        edit((d) =>
          d[group].some((r) => r.id === id)
            ? { ...d, [group]: d[group].filter((r) => r.id !== id) }
            : d,
        ),
      setBodyKind: (activeBodyKind) =>
        edit((d) => (d.activeBodyKind === activeBodyKind ? d : { ...d, activeBodyKind })),
      setBodyDraft: (body) => {
        const copy = structuredClone(body)
        edit((d) => ({ ...d, bodyDrafts: { ...d.bodyDrafts, [copy.kind]: copy } }))
      },
      setSection: (section) =>
        set((s) => (s.view.section === section ? s : { view: { ...s.view, section } })),
      setScrollTop: (scrollTop) => {
        if (Number.isFinite(scrollTop) && scrollTop >= 0 && get().view.scrollTop !== scrollTop)
          set((s) => ({ view: { ...s.view, scrollTop } }))
      },
    }
  })
}
export type TabStore = ReturnType<typeof createTabStore>
