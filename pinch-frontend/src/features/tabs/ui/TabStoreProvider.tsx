import type { ReactNode } from 'react'
import type { TabStore } from '../model/create-tab-store'
import { TabContext } from './tab-context'

export function TabStoreProvider({ store, children }: { store: TabStore; children: ReactNode }) {
  return <TabContext.Provider value={store}>{children}</TabContext.Provider>
}
