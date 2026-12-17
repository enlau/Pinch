import type { RequestTabState } from './types'
export const selectDirty = (state: RequestTabState) => state.draft.revision !== state.cleanRevision
export const selectMethod = (state: RequestTabState) => state.draft.method
export const selectRunPhase = (state: RequestTabState) => state.execution.phase
