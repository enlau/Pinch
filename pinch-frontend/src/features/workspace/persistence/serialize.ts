import type { EnvironmentCatalog } from '@/features/variables/model/environment-store'
import type { Variable } from '@/features/variables/model/types'
import type { TabStore } from '@/features/tabs/model/create-tab-store'
import type { RequestDraft, TextRow } from '@/features/requests/model/request'
import type { CollectionState } from '../model/collection-store'
import type { WorkspaceState } from '../model/types'
import { snapshotSchema } from './schema'
const sensitiveHeader = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key)$/i
function redact(row: TextRow): TextRow {
  return row.secret ? { ...row, value: '', enabled: false } : row
}
function redactDraft(source: RequestDraft): RequestDraft {
  const draft = structuredClone(source)
  draft.headers = draft.headers.map((row) =>
    redact({ ...row, secret: row.secret || sensitiveHeader.test(row.name.trim()) }),
  )
  draft.query = draft.query.map(redact)
  draft.overrides = draft.overrides.map(redact)
  draft.bodyDrafts.urlencoded.rows = draft.bodyDrafts.urlencoded.rows.map(redact)
  draft.bodyDrafts.multipart.rows = draft.bodyDrafts.multipart.rows.map((row) =>
    row.kind === 'file' ? { ...row, fileRef: null } : { ...redact(row), kind: 'text' },
  )
  draft.bodyDrafts.binary.fileRef = null
  return draft
}
export function serializeSnapshot(
  workspace: WorkspaceState,
  stores: ReadonlyMap<string, TabStore>,
  catalog?: EnvironmentCatalog,
  collections?: CollectionState,
): string {
  const snapshot = {
    version: catalog ? 2 : 1,
    ...(catalog
      ? {
          catalog: {
            ...catalog,
            globals: catalog.globals.map(redactVariable),
            environments: catalog.environments.map((e) => ({
              ...e,
              variables: e.variables.map(redactVariable),
            })),
          },
        }
      : {}),
    ...(catalog && collections
      ? {
          collections: {
            rootIds: collections.rootIds,
            nodes: Object.fromEntries(
              Object.entries(collections.nodes).map(([id, node]) => [
                id,
                node.kind === 'request' ? { ...node, draft: redactDraft(node.draft) } : node,
              ]),
            ),
          },
        }
      : {}),
    activeTabId: workspace.activeTabId,
    layout: { ...workspace.layout },
    tabs: workspace.tabIds.map((id) => {
      const tab = stores.get(id)?.getState()
      if (!tab) throw new Error('Missing tab during serialization')
      return {
        id,
        title: tab.name,
        name: tab.name,
        hasCustomName: tab.hasCustomName,
        requestId: tab.requestId,
        draft: redactDraft(tab.draft),
        cleanRevision: tab.cleanRevision,
        view: { ...tab.view },
      }
    }),
  }
  const encoded = JSON.stringify(snapshotSchema.parse(snapshot))
  if (encoded.length > 5_242_880) throw new Error('Workspace exceeds the 5 MiB snapshot limit')
  return encoded
}

function redactVariable(row: Variable): Variable {
  return row.secret ? { ...row, value: '', enabled: false } : row
}
