import { createStore } from 'zustand/vanilla'
import type { RequestDraft } from '@/features/requests/model/request'

export interface CollectionFolder {
  id: string
  kind: 'folder'
  name: string
  parentId: string | null
  childIds: string[]
  expanded: boolean
}

export interface CollectionRequest {
  id: string
  kind: 'request'
  name: string
  parentId: string
  draft: RequestDraft
}

export type CollectionNode = CollectionFolder | CollectionRequest

export interface CollectionState {
  rootIds: string[]
  nodes: Record<string, CollectionNode>
  createFolder(parentId: string | null, name: string): string | null
  addRequest(parentId: string, name: string, draft: RequestDraft): string | null
  renameNode(id: string, name: string): void
  toggleFolder(id: string): void
}

export function createCollectionStore() {
  return createStore<CollectionState>()((set, get) => ({
    rootIds: [],
    nodes: {},
    createFolder(parentId, name) {
      if (Object.keys(get().nodes).length >= 1000) return null
      const parent = parentId === null ? null : get().nodes[parentId]
      if (parentId !== null && parent?.kind !== 'folder') return null
      const id = crypto.randomUUID()
      const folder: CollectionFolder = {
        id,
        kind: 'folder',
        name: name.trim().slice(0, 120) || 'New folder',
        parentId,
        childIds: [],
        expanded: true,
      }
      set((state) => ({
        rootIds: parentId === null ? [...state.rootIds, id] : state.rootIds,
        nodes: {
          ...state.nodes,
          [id]: folder,
          ...(parent?.kind === 'folder'
            ? { [parentId!]: { ...parent, expanded: true, childIds: [...parent.childIds, id] } }
            : {}),
        },
      }))
      return id
    },
    addRequest(parentId, name, draft) {
      if (Object.keys(get().nodes).length >= 1000) return null
      const parent = get().nodes[parentId]
      if (parent?.kind !== 'folder') return null
      const id = crypto.randomUUID()
      const request: CollectionRequest = {
        id,
        kind: 'request',
        name: name.trim().slice(0, 120) || 'Untitled Request',
        parentId,
        draft: structuredClone(draft),
      }
      set((state) => ({
        nodes: {
          ...state.nodes,
          [id]: request,
          [parentId]: { ...parent, expanded: true, childIds: [...parent.childIds, id] },
        },
      }))
      return id
    },
    renameNode(id, value) {
      const node = get().nodes[id]
      if (!node) return
      const name = value.trim().slice(0, 120)
      if (!name || name === node.name) return
      set((state) => ({ nodes: { ...state.nodes, [id]: { ...node, name } } }))
    },
    toggleFolder(id) {
      const folder = get().nodes[id]
      if (folder?.kind !== 'folder') return
      set((state) => ({
        nodes: { ...state.nodes, [id]: { ...folder, expanded: !folder.expanded } },
      }))
    },
  }))
}
