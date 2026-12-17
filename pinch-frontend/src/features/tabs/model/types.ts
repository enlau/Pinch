import type { Diagnostic } from '@/shared/lib/diagnostics'
import type {
  BodyDraft,
  BodyKind,
  EditorSection,
  RequestDraft,
  RequestMethod,
  RowGroup,
  TextRowPatch,
} from '@/features/requests/model/request'
import type { ExecutionState, RunSummary, LiveTiming } from '@/features/responses/model/types'
export type TabId = string
export interface TabView {
  section: EditorSection
  scrollTop: number
}
export interface TabSeed {
  title: string
  name?: string | undefined
  hasCustomName?: boolean | undefined
  requestId?: string | null | undefined
  draft: RequestDraft
  cleanRevision: number
  view: TabView
}
export interface RequestTabState extends TabSeed {
  id: TabId
  name: string
  hasCustomName: boolean
  requestId: string | null
  diagnostics: Diagnostic[]
  execution: ExecutionState
  history: RunSummary[]
  liveTiming: LiveTiming | null
  lastResponseRef: string | null
  rename(title: string): void
  updateTabName(id: TabId, name: string, automatic?: boolean): void
  applyCollectionName(name: string): void
  setSuggestedName(name: string): void
  setMethod(method: RequestMethod): void
  setUrl(url: string): void
  setEnvironment(environmentId: string | null): void
  setCredentials(credentials: RequestDraft['credentials']): void
  setTimeoutMs(timeoutMs: number): void
  addRow(group: RowGroup): string
  patchRow(group: RowGroup, id: string, patch: TextRowPatch): void
  removeRow(group: RowGroup, id: string): void
  setBodyKind(kind: BodyKind): void
  setBodyDraft(body: BodyDraft): void
  setSection(section: EditorSection): void
  setScrollTop(scrollTop: number): void
}
