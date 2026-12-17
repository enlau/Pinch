import { createContext, useContext } from 'react'
import { useStore } from 'zustand'
import type { TabStore } from '../model/create-tab-store'
import type { RequestTabState } from '../model/types'

export const TabContext = createContext<TabStore | null>(null)

export function useRequestTab<T>(selector: (state: RequestTabState) => T): T {
  const store = useContext(TabContext)
  if (!store) throw new Error('useRequestTab must be used within TabStoreProvider.')
  return useStore(store, selector)
}
