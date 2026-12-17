export type RequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
export const requestMethods: readonly RequestMethod[] = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]
export interface TextRow {
  id: string
  enabled: boolean
  name: string
  value: string
  secret: boolean
}
export type RowGroup = 'query' | 'headers' | 'overrides'
export type TextRowPatch = Partial<Pick<TextRow, 'enabled' | 'name' | 'value' | 'secret'>>
export interface FileDraft {
  fileRef: string | null
  filename: string
}
export type MultipartRow =
  | (TextRow & { kind: 'text' })
  | (FileDraft & { id: string; kind: 'file'; enabled: boolean; name: string })
export type BodyDraft =
  | { kind: 'none' }
  | { kind: 'json'; text: string }
  | { kind: 'text'; text: string; mediaType: string }
  | { kind: 'urlencoded'; rows: TextRow[] }
  | { kind: 'multipart'; rows: MultipartRow[] }
  | ({ kind: 'binary'; mediaType: string } & FileDraft)
export type BodyKind = BodyDraft['kind']
export type BodyDrafts = { [K in BodyKind]: Extract<BodyDraft, { kind: K }> }
export interface RequestDraft {
  revision: number
  method: RequestMethod
  url: string
  query: TextRow[]
  headers: TextRow[]
  overrides: TextRow[]
  environmentId: string | null
  credentials: 'omit' | 'include'
  timeoutMs: number
  activeBodyKind: BodyKind
  bodyDrafts: BodyDrafts
}
export function createTextRow(): TextRow {
  return { id: crypto.randomUUID(), enabled: true, name: '', value: '', secret: false }
}
export function createRequestDraft(environmentId: string | null = 'local'): RequestDraft {
  return {
    revision: 0,
    method: 'GET',
    url: '',
    query: [],
    headers: [],
    overrides: [],
    environmentId,
    credentials: 'omit',
    timeoutMs: 30_000,
    activeBodyKind: 'none',
    bodyDrafts: {
      none: { kind: 'none' },
      json: { kind: 'json', text: '' },
      text: { kind: 'text', text: '', mediaType: 'text/plain' },
      urlencoded: { kind: 'urlencoded', rows: [] },
      multipart: { kind: 'multipart', rows: [] },
      binary: {
        kind: 'binary',
        fileRef: null,
        filename: '',
        mediaType: 'application/octet-stream',
      },
    },
  }
}
export function duplicateDraft(source: RequestDraft): RequestDraft {
  const draft = structuredClone(source)
  draft.revision = 0
  for (const rows of [
    draft.query,
    draft.headers,
    draft.overrides,
    draft.bodyDrafts.urlencoded.rows,
    draft.bodyDrafts.multipart.rows,
  ]) {
    for (const row of rows) row.id = crypto.randomUUID()
  }
  return draft
}
export type EditorSection = 'query' | 'headers' | 'body' | 'overrides' | 'settings'
