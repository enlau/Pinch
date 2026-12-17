import { z } from 'zod'
import { requestMethods } from '@/features/requests/model/request'
import { limits } from '@/shared/config/limits'
const text = z.string().max(1_048_576)
const id = z.string().min(1).max(128)
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const row = z
  .object({ id, enabled: z.boolean(), name: text, value: text, secret: z.boolean() })
  .strict()
const uniqueRows = <T extends z.ZodType<{ id: string }>>(schema: T) =>
  z
    .array(schema)
    .max(500)
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, 'Duplicate row IDs')
const file = { fileRef: z.null(), filename: text }
const multipartRow = z.discriminatedUnion('kind', [
  row.extend({ kind: z.literal('text') }),
  z.object({ id, enabled: z.boolean(), name: text, kind: z.literal('file'), ...file }).strict(),
])
export const requestDraftSchema = z
  .object({
    revision,
    method: z.enum(requestMethods),
    url: text,
    query: uniqueRows(row),
    headers: uniqueRows(row),
    overrides: uniqueRows(row),
    environmentId: id.nullable(),
    credentials: z.enum(['omit', 'include']),
    timeoutMs: z.number().int().min(1).max(120_000),
    activeBodyKind: z.enum(['none', 'json', 'text', 'urlencoded', 'multipart', 'binary']),
    bodyDrafts: z
      .object({
        none: z.object({ kind: z.literal('none') }).strict(),
        json: z.object({ kind: z.literal('json'), text }).strict(),
        text: z.object({ kind: z.literal('text'), text, mediaType: text }).strict(),
        urlencoded: z.object({ kind: z.literal('urlencoded'), rows: uniqueRows(row) }).strict(),
        multipart: z
          .object({ kind: z.literal('multipart'), rows: uniqueRows(multipartRow) })
          .strict(),
        binary: z.object({ kind: z.literal('binary'), mediaType: text, ...file }).strict(),
      })
      .strict(),
  })
  .strict()
const tab = z
  .object({
    id,
    title: z.string().max(120),
    name: z.string().max(120).optional(),
    hasCustomName: z.boolean().optional(),
    requestId: id.nullable().optional(),
    draft: requestDraftSchema,
    cleanRevision: z.number().int().min(-1).max(Number.MAX_SAFE_INTEGER),
    view: z
      .object({
        section: z.enum(['query', 'headers', 'body', 'overrides', 'settings']),
        scrollTop: z.number().finite().min(0).max(10_000_000),
      })
      .strict(),
  })
  .strict()
  .refine((t) => t.cleanRevision <= t.draft.revision, 'Invalid clean revision')
const collectionNode = z.discriminatedUnion('kind', [
  z
    .object({
      id,
      kind: z.literal('folder'),
      name: z.string().max(120),
      parentId: id.nullable(),
      childIds: z.array(id).max(1000),
      expanded: z.boolean(),
    })
    .strict(),
  z
    .object({
      id,
      kind: z.literal('request'),
      name: z.string().max(120),
      parentId: id,
      draft: requestDraftSchema,
    })
    .strict(),
])
const collections = z
  .object({
    rootIds: z.array(id).max(1000),
    nodes: z.record(id, collectionNode),
  })
  .strict()
  .superRefine((tree, ctx) => {
    const entries = Object.entries(tree.nodes)
    if (entries.length > 1000 || new Set(tree.rootIds).size !== tree.rootIds.length) {
      ctx.addIssue({ code: 'custom', message: 'Invalid collection size or root IDs' })
      return
    }
    const visited = new Set<string>()
    const walk = (nodeId: string, parentId: string | null): void => {
      const node = tree.nodes[nodeId]
      if (!node || visited.has(nodeId) || node.parentId !== parentId) {
        ctx.addIssue({ code: 'custom', message: 'Invalid collection tree' })
        return
      }
      visited.add(nodeId)
      if (node.kind === 'folder') {
        if (new Set(node.childIds).size !== node.childIds.length)
          ctx.addIssue({ code: 'custom', message: 'Duplicate collection child' })
        for (const childId of node.childIds) walk(childId, nodeId)
      }
    }
    for (const rootId of tree.rootIds) {
      if (tree.nodes[rootId]?.kind !== 'folder')
        ctx.addIssue({ code: 'custom', message: 'Collection roots must be folders' })
      else walk(rootId, null)
    }
    if (entries.some(([key, node]) => key !== node.id) || visited.size !== entries.length)
      ctx.addIssue({ code: 'custom', message: 'Disconnected collection nodes' })
  })
const snapshotV1 = z
  .object({
    version: z.literal(1),
    tabs: z.array(tab).max(limits.openTabs),
    activeTabId: id.nullable(),
    layout: z
      .object({ splitRatio: z.number().min(0.25).max(0.8), sidebarOpen: z.boolean() })
      .strict(),
  })
  .strict()
  .superRefine((snapshot, ctx) => {
    const ids = snapshot.tabs.map((t) => t.id)
    if (
      new Set(ids).size !== ids.length ||
      (ids.length > 0 ? !ids.includes(snapshot.activeTabId ?? '') : snapshot.activeTabId !== null)
    ) {
      ctx.addIssue({ code: 'custom', message: 'Invalid tab identity or active selection' })
    }
  })
const variable = z
  .object({
    id: id.optional(),
    name: text,
    value: text,
    enabled: z.boolean().optional(),
    secret: z.boolean().optional(),
  })
  .strict()
const catalog = z
  .object({
    revision,
    defaultId: id.nullable(),
    globals: z.array(variable).max(500),
    environments: z
      .array(
        z.object({ id, name: z.string().max(120), variables: z.array(variable).max(500) }).strict(),
      )
      .max(100),
  })
  .strict()
  .refine(
    (c) =>
      new Set(c.environments.map((e) => e.id)).size === c.environments.length &&
      (c.defaultId === null || c.environments.some((e) => e.id === c.defaultId)),
    'Invalid environment catalog',
  )
const snapshotV2 = z
  .object({
    ...snapshotV1.shape,
    version: z.literal(2),
    catalog,
    collections: collections.optional(),
  })
  .strict()
  .superRefine((snapshot, ctx) => {
    const { catalog: ignored, collections: ignoredCollections, ...legacy } = snapshot
    void ignored
    void ignoredCollections
    if (!snapshotV1.safeParse({ ...legacy, version: 1 }).success)
      ctx.addIssue({ code: 'custom', message: 'Invalid workspace layout' })
    const requestIds = snapshot.tabs
      .map((tab) => tab.requestId)
      .filter((requestId): requestId is string => typeof requestId === 'string')
    if (
      new Set(requestIds).size !== requestIds.length ||
      requestIds.some((requestId) => snapshot.collections?.nodes[requestId]?.kind !== 'request')
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid saved request tab reference' })
  })
export const snapshotSchema = z.union([snapshotV1, snapshotV2])
export type WorkspaceSnapshot = z.infer<typeof snapshotSchema>
