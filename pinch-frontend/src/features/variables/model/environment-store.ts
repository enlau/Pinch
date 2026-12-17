import { createStore } from 'zustand/vanilla'
import type { EnvironmentSummary, Variable } from './types'
export interface EnvironmentCatalog {
  globals: Variable[]
  environments: EnvironmentSummary[]
  defaultId: string | null
  revision: number
}
export function createEnvironmentStore(origin: string) {
  return createStore<EnvironmentCatalog>(() => ({
    globals: [],
    environments: [
      { id: 'local', name: 'Local environment', variables: [{ name: 'base_url', value: origin }] },
    ],
    defaultId: 'local',
    revision: 0,
  }))
}
