import { createStore } from 'zustand/vanilla'
import type { WorkspaceState } from './types'
export function createWorkspaceStore(initialId?: string) {
  return createStore<WorkspaceState>()((set) => ({
    tabIds: initialId ? [initialId] : [],
    activeTabId: initialId ?? null,
    layout: { splitRatio: 0.55, sidebarOpen: true },
    activateTab: (id) =>
      set((state) =>
        state.tabIds.includes(id) && state.activeTabId !== id ? { activeTabId: id } : state,
      ),
    setSplitRatio: (ratio) => {
      if (!Number.isFinite(ratio)) return
      const splitRatio = Math.min(0.8, Math.max(0.25, ratio))
      set((s) => (s.layout.splitRatio === splitRatio ? s : { layout: { ...s.layout, splitRatio } }))
    },
    setSidebarOpen: (sidebarOpen) =>
      set((s) =>
        s.layout.sidebarOpen === sidebarOpen ? s : { layout: { ...s.layout, sidebarOpen } },
      ),
  }))
}
