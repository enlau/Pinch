import type { Diagnostic } from '@/shared/lib/diagnostics'
import { captureScope, substitute, type Scope } from '@/features/variables/engine/tokens'
import type { EnvironmentCatalog } from '@/features/variables/model/environment-store'
import { requestMethods, type RequestDraft, type TextRow } from '../model/request'

export const MAX_REQUEST_BYTES = 10 * 1024 * 1024
const headerName = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/
const forbidden = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'permissions-policy',
  'referer',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
  'x-http-method',
  'x-http-method-override',
  'x-method-override',
])
const mediaType = /^[!#$%&'*+.^_`|~\w-]+\/[!#$%&'*+.^_`|~\w-]+(?:\s*;[^\r\n]*)?$/
export interface CompiledRequest {
  url: string
  previewUrl: string
  method: string
  headers: Headers
  body: BodyInit | null
  credentials: RequestCredentials
  redirect: 'follow' | 'error'
}
export type Compilation =
  { ok: true; request: CompiledRequest } | { ok: false; diagnostics: Diagnostic[] }
interface Context {
  scope: Scope
  diagnostics: Diagnostic[]
  resolve(source: string, field: string): string
  error(field: string, code: string, message: string): void
}
function rows(rows: readonly TextRow[], path: string, ctx: Context): [string, string][] {
  const result: [string, string][] = []
  for (const row of rows) {
    if (!row.enabled || (!row.name && !row.value)) continue
    const field = `${path}[${row.id}]`
    const name = ctx.resolve(row.name, `${field}.name`)
    const value = ctx.resolve(row.value, `${field}.value`)
    if (!name) ctx.error(field, 'missing-name', 'An enabled field with a value needs a name.')
    else result.push([name, value])
  }
  return result
}
function resolveUrl(draft: RequestDraft, origin: string, ctx: Context, redact: boolean): string {
  const resolve = (s: string, path: string) =>
    substitute(s, ctx.scope, path, redact ? [] : ctx.diagnostics, redact)
  const source = resolve(draft.url, 'url')
  if (!source.trim()) {
    if (!redact) ctx.error('url', 'empty-url', 'Enter a request URL.')
    return ''
  }
  try {
    const url = new URL(source, `${origin.replace(/\/+$/, '')}/`)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      source.includes('#')
    ) {
      if (!redact)
        ctx.error(
          'url',
          'invalid-url',
          'Use HTTP or HTTPS without embedded credentials or a fragment.',
        )
      return ''
    }
    if (url.href.length > 65_536) {
      if (!redact) ctx.error('url', 'url-limit', 'Resolved URLs are limited to 64 KiB.')
      return ''
    }
    for (const row of draft.query) {
      if (!row.enabled || (!row.name && !row.value)) continue
      const field = `query[${row.id}]`
      const name = resolve(row.name, `${field}.name`)
      const value = redact && row.secret ? '[REDACTED]' : resolve(row.value, `${field}.value`)
      if (!name && !redact) ctx.error(field, 'missing-name', 'A query value needs a name.')
      else if (name) url.searchParams.append(name, value)
      if (url.href.length > 65_536) {
        if (!redact) ctx.error(field, 'url-limit', 'Resolved URLs are limited to 64 KiB.')
        return ''
      }
    }
    return url.href
  } catch {
    if (!redact) ctx.error('url', 'invalid-url', 'The resolved request URL is invalid.')
    return ''
  }
}
export function previewRequestUrl(
  draft: RequestDraft,
  catalog: EnvironmentCatalog,
  origin: string,
): string {
  const scope = captureScope(draft.overrides, draft.environmentId, catalog)
  return resolveUrl(
    draft,
    origin,
    { scope, diagnostics: [], resolve: (s) => s, error: () => {} },
    true,
  )
}
export function compileRequest(
  draft: RequestDraft,
  catalog: EnvironmentCatalog,
  origin: string,
  getFile: (ref: string) => File | undefined,
): Compilation {
  const scope = captureScope(draft.overrides, draft.environmentId, catalog)
  const diagnostics = [...scope.diagnostics]
  let expanded = 0
  const resolve = (source: string, field: string) => {
    if (expanded > MAX_REQUEST_BYTES) return ''
    const value = substitute(source, scope, field, diagnostics)
    expanded += value.length
    if (expanded > MAX_REQUEST_BYTES)
      diagnostics.push({
        field,
        code: 'expansion-limit',
        message: 'Combined resolved fields exceed 10 MiB.',
      })
    return value
  }
  const ctx: Context = {
    scope,
    diagnostics,
    resolve,
    error: (field, code, message) => diagnostics.push({ field, code, message }),
  }
  const url = resolveUrl(draft, origin, ctx, false)
  const previewUrl = resolveUrl(draft, origin, ctx, true)
  if (!Number.isInteger(draft.timeoutMs) || draft.timeoutMs < 1 || draft.timeoutMs > 120_000)
    ctx.error('timeoutMs', 'invalid-timeout', 'Timeout must be between 1 and 120000 milliseconds.')
  if (!requestMethods.includes(draft.method))
    ctx.error('method', 'invalid-method', 'Choose a supported HTTP method.')
  const headers = new Headers()
  for (const row of draft.headers) {
    const field = `headers[${row.id}]`
    for (const [name, value] of rows([row], 'headers', ctx)) {
      const lower = name.toLowerCase()
      if (
        !headerName.test(name) ||
        /[\r\n\0]/.test(value) ||
        forbidden.has(lower) ||
        /^(sec-|proxy-)/i.test(name)
      ) {
        ctx.error(field, 'invalid-header', 'A header is invalid or controlled by the browser.')
        continue
      }
      if (lower === 'content-type' && headers.has(lower))
        ctx.error(field, 'duplicate-content-type', 'Use one Content-Type header.')
      try {
        headers.append(name, value)
      } catch {
        ctx.error(field, 'invalid-header', 'Header values must be valid HTTP byte strings.')
      }
    }
  }
  const setContentType = (
    type: string,
    compatible: (value: string) => boolean = (value) =>
      value.split(';')[0]?.trim().toLowerCase() === type.split(';')[0]?.trim().toLowerCase(),
  ) => {
    if (!mediaType.test(type)) {
      ctx.error('body.mediaType', 'invalid-media-type', 'Enter a valid media type.')
      return
    }
    const explicit = headers.get('content-type')
    if (explicit && (!mediaType.test(explicit) || !compatible(explicit)))
      ctx.error(
        'headers',
        'incompatible-content-type',
        'Content-Type does not match the selected body mode.',
      )
    else if (!explicit) {
      try {
        headers.set('content-type', type)
      } catch {
        ctx.error(
          'body.mediaType',
          'invalid-media-type',
          'Media types must be valid HTTP byte strings.',
        )
      }
    }
  }
  const bodyDraft = draft.bodyDrafts[draft.activeBodyKind]
  let body: BodyInit | null = null
  let bodyBytes = 0
  const get = (ref: string | null, field: string) => {
    const file = ref ? getFile(ref) : undefined
    if (!file) ctx.error(field, 'missing-file', 'Choose the file again before sending.')
    return file
  }
  if ((draft.method === 'GET' || draft.method === 'HEAD') && bodyDraft.kind !== 'none')
    ctx.error('body', 'body-not-allowed', 'GET and HEAD requests must use the None body mode.')
  switch (bodyDraft.kind) {
    case 'none':
      break
    case 'json': {
      if (bodyDraft.text.length > 1_048_576) {
        ctx.error('body', 'text-limit', 'JSON source exceeds 1 MiB.')
        break
      }
      try {
        const parsed: unknown = JSON.parse(bodyDraft.text)
        const visit = (value: unknown, path: string, depth: number): unknown => {
          if (depth > 100) throw new Error('depth')
          if (typeof value === 'string') return ctx.resolve(value, path)
          if (Array.isArray(value))
            return value.map((v: unknown, i) => visit(v, `${path}[${i}]`, depth + 1))
          if (value !== null && typeof value === 'object')
            return Object.fromEntries(
              Object.entries(value).map(([k, v]) => [k, visit(v, `${path}.${k}`, depth + 1)]),
            )
          return value
        }
        body = JSON.stringify(visit(parsed, 'body.json', 0))
      } catch {
        ctx.error(
          'body.json',
          'invalid-json',
          'Enter valid JSON (at most 100 levels deep); tokens must be inside string values.',
        )
      }
      setContentType('application/json', (v) =>
        /^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(v),
      )
      break
    }
    case 'text':
      body = ctx.resolve(bodyDraft.text, 'body.text')
      setContentType(ctx.resolve(bodyDraft.mediaType, 'body.mediaType'))
      break
    case 'urlencoded':
      body = new URLSearchParams(rows(bodyDraft.rows, 'body.urlencoded', ctx))
      setContentType('application/x-www-form-urlencoded;charset=UTF-8')
      break
    case 'multipart': {
      const form = new FormData()
      for (const row of bodyDraft.rows) {
        if (!row.enabled) continue
        if (row.kind === 'text') {
          for (const [name, value] of rows([row], 'body.multipart', ctx)) {
            form.append(name, value)
            bodyBytes += new TextEncoder().encode(name + value).byteLength + 512
          }
        } else {
          if (!row.name && !row.fileRef && !row.filename) continue
          const field = `body.multipart[${row.id}]`
          const name = ctx.resolve(row.name, `${field}.name`)
          if (!name) ctx.error(field, 'missing-name', 'A file needs a field name.')
          const file = get(row.fileRef, field)
          if (file) {
            form.append(name, file, file.name)
            bodyBytes += file.size + new TextEncoder().encode(name + file.name).byteLength + 512
          }
        }
      }
      if (headers.has('content-type'))
        ctx.error(
          'headers',
          'multipart-boundary',
          'Remove Content-Type so the browser can create the multipart boundary.',
        )
      body = form
      break
    }
    case 'binary': {
      const file = get(bodyDraft.fileRef, 'body.binary')
      if (file) {
        body = file
        bodyBytes = file.size
        setContentType(
          ctx.resolve(bodyDraft.mediaType, 'body.mediaType') ||
            file.type ||
            'application/octet-stream',
          () => true,
        )
      }
      break
    }
  }
  if (typeof body === 'string' || body instanceof URLSearchParams)
    bodyBytes = new TextEncoder().encode(String(body)).byteLength
  if (bodyBytes > MAX_REQUEST_BYTES)
    ctx.error(
      'body',
      'request-limit',
      'Request bodies are limited to 10 MiB, including multipart overhead.',
    )
  if (new TextEncoder().encode(url).length > 65_536)
    ctx.error('url', 'url-limit', 'Resolved URLs are limited to 64 KiB.')
  if ([...headers].reduce((size, [k, v]) => size + k.length + v.length, 0) > 65_536)
    ctx.error('headers', 'header-limit', 'Request headers are limited to 64 KiB.')
  if (diagnostics.length) return { ok: false, diagnostics }
  // Fetch strips Authorization on an origin change. Other headers/body credentials have
  // no equivalent browser guarantee; blocking redirects is the only inspectable safe policy.
  const safeHeaders = new Set(['accept', 'accept-language', 'content-language', 'authorization'])
  const redirect =
    body === null &&
    draft.credentials === 'omit' &&
    url === previewUrl &&
    [...headers.keys()].every((h) => safeHeaders.has(h))
      ? 'follow'
      : 'error'
  return {
    ok: true,
    request: {
      url,
      previewUrl,
      method: draft.method,
      headers,
      body,
      credentials: draft.credentials,
      redirect,
    },
  }
}
