import type { TabId } from '@/features/tabs/model/types'
export interface WorkspaceLayout {
  splitRatio: number
  sidebarOpen: boolean
}
export interface WorkspaceState {
  tabIds: TabId[]
  activeTabId: TabId | null
  layout: WorkspaceLayout
  activateTab(id: TabId): void
  setSplitRatio(ratio: number): void
  setSidebarOpen(open: boolean): void
}
