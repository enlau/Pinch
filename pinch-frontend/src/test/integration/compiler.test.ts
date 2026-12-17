import { describe, expect, it } from 'vitest'
import { captureScope, substitute } from '@/features/variables/engine/tokens'
import { createEnvironmentStore } from '@/features/variables/model/environment-store'
import { compileRequest, previewRequestUrl } from '@/features/requests/compiler/compile-request'
import {
  createRequestDraft,
  createTextRow,
  type RequestDraft,
} from '@/features/requests/model/request'
import type { Diagnostic } from '@/shared/lib/diagnostics'
const origin = 'http://127.0.0/api/v1/'
const row = (name: string, value: string, enabled = true) => ({
  ...createTextRow(),
  name,
  value,
  enabled,
})
const catalog = () => createEnvironmentStore('http://127.0.0').getState()
const draft = () => ({ ...createRequestDraft(), url: '/echo' })
function compile(d = draft(), c = catalog(), file?: File) {
  return compileRequest(d, c, origin, () => file)
}
function request(d = draft(), c = catalog(), file?: File) {
  const result = compile(d, c, file)
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  return result.request
}
function errors(d: RequestDraft) {
  const result = compile(d)
  if (result.ok) throw new Error('Expected validation errors')
  return result.diagnostics.map((e) => e.code)
}
describe('single-pass variables', () => {
  it('uses tab > environment > globals; empty and terminal values stay literal', () => {
    const c = catalog()
    c.globals = [row('n', 'global'), row('global', '😀'), row('__proto__', 'safe')]
    c.environments = [
      { id: 'local', name: 'Local', variables: [row('n', 'env'), row('empty', '')] },
    ]
    const scope = captureScope(
      [row('n', '$&{{global}}'), row('disabled', 'bad', false)],
      'local',
      c,
    )
    const diagnostics: Diagnostic[] = []
    expect(
      substitute('{{ n }} {{n}}/{{global}}/{{empty}}/{{__proto__}}', scope, 'url', diagnostics),
    ).toBe('$&{{global}} $&{{global}}/😀//safe')
    expect(diagnostics).toEqual([])
    expect(captureScope([], 'local', c).values.get('n')?.value).toBe('env')
    expect(captureScope([], null, c).values.get('n')?.value).toBe('global')
  })
  it.each([
    '{{missing}}',
    '{{ bad name }}',
    '{{unclosed',
    'orphan}}',
    '{{outer{{inner}}}}',
    '{{\nx}}',
  ])('reports offsets for %s without exposing values', (source) => {
    const diagnostics: Diagnostic[] = []
    substitute(source, captureScope([], null, catalog()), 'headers[row].value', diagnostics)
    expect(diagnostics.length).toBeGreaterThan(0)
    expect(diagnostics[0]).toMatchObject({
      field: 'headers[row].value',
      start: expect.any(Number),
      end: expect.any(Number),
    })
  })
  it('rejects duplicate names within a scope, respects case, and rejects a deleted selection', () => {
    const scope = captureScope(
      [row('x', 'one'), row('x', 'two'), row('X', 'three')],
      'deleted',
      catalog(),
    )
    expect(scope.diagnostics.map((d) => d.code)).toEqual([
      'missing-environment',
      'duplicate-variable',
    ])
    expect(scope.values.get('X')?.value).toBe('three')
  })
})
describe('request compiler', () => {
  it('resolves relative paths beneath the configured base and keeps query order/duplicates encoded once', () => {
    const d = draft()
    d.url = 'users?x=first'
    d.query = [
      row('x', 'a b&😀'),
      row('x', '%2F'),
      row('', ''),
      row('disabled', '{{missing}}', false),
    ]
    const url = new URL(request(d).url)
    expect(url.href).toContain('http://127.0.0.0/api/v1/users?x=first')
    expect(url.searchParams.getAll('x')).toEqual(['first', 'a b&😀', '%2F'])
  })
  it.each([
    'ftp://example.test',
    'http://user:pass@example.test',
    '/path#fragment',
    '',
    'http://[broken',
  ])('rejects invalid URL %s', (url) => {
    expect(compile({ ...draft(), url }).ok).toBe(false)
  })
  it('redacts secret tokens/query fields in canonical preview', () => {
    const d = draft()
    d.url = '/{{key}}'
    d.overrides = [{ ...row('key', 'private'), secret: true }]
    d.query = [{ ...row('q', 'sensitive'), secret: true }]
    const result = request(d)
    expect(result.url).toContain('/private')
    expect(result.previewUrl).not.toMatch(/private|sensitive/)
    expect(result.redirect).toBe('error')
    expect(previewRequestUrl(d, catalog(), origin)).toBe(result.previewUrl)
  })
  it('substitutes JSON string values safely, preserving keys, types and __proto__', () => {
    const d = draft()
    d.method = 'POST'
    d.activeBodyKind = 'json'
    d.overrides = [row('value', '"\n😀')]
    d.bodyDrafts.json.text =
      '{"{{literalKey}}":"{{value}}","n":3,"nested":["{{value}}"],"__proto__":{"ok":true}}'
    const compiled = request(d)
    expect(JSON.parse(String(compiled.body))).toEqual({
      '{{literalKey}}': '"\n😀',
      n: 3,
      nested: ['"\n😀'],
      ['__proto__']: { ok: true },
    })
    expect(compiled.headers.get('content-type')).toBe('application/json')
    d.bodyDrafts.json.text = '{"v":{{value}}}'
    expect(errors(d)).toContain('invalid-json')
  })
  it('compiles text, repeated urlencoded fields and None without inventing a content type', () => {
    expect(request().headers.has('content-type')).toBe(false)
    const d = draft()
    d.method = 'POST'
    d.activeBodyKind = 'text'
    d.bodyDrafts.text = {
      kind: 'text',
      text: '{{base_url}}',
      mediaType: 'text/plain;charset=UTF-8',
    }
    expect(request(d).body).toBe('http://127.0.0')
    d.activeBodyKind = 'urlencoded'
    d.bodyDrafts.urlencoded.rows = [row('x', 'a& b'), row('x', '%20')]
    expect(String(request(d).body)).toBe('x=a%26+b&x=%2520')
  })
  it('leaves multipart boundaries to Fetch and preserves immutable binary files', () => {
    const d = draft()
    d.method = 'POST'
    d.activeBodyKind = 'multipart'
    const file = new File(['{{unchanged}}'], 'sample.txt', { type: 'text/plain' })
    d.bodyDrafts.multipart.rows = [
      { ...row('text', '{{base_url}}'), kind: 'text' },
      {
        id: 'file',
        enabled: true,
        name: 'upload',
        kind: 'file',
        fileRef: 'f',
        filename: 'sample.txt',
      },
    ]
    const compiled = request(d, catalog(), file)
    expect(compiled.headers.has('content-type')).toBe(false)
    expect((compiled.body as FormData).get('text')).toBe('http://127.0.0')
    expect(((compiled.body as FormData).get('upload') as File).name).toBe('sample.txt')
    d.headers = [row('Content-Type', 'multipart/form-data')]
    expect(errors(d)).toContain('multipart-boundary')
    d.headers = []
    d.activeBodyKind = 'binary'
    d.bodyDrafts.binary = { kind: 'binary', fileRef: 'f', filename: file.name, mediaType: '' }
    expect(request(d, catalog(), file).body).toBe(file)
    expect(request(d, catalog(), file).headers.get('content-type')).toBe('text/plain')
    expect(errors(d)).toContain('missing-file')
  })
  it.each([
    'Host',
    'Cookie',
    'Origin',
    'Content-Length',
    'Sec-Fetch-Site',
    'Proxy-Authorization',
    'Bad Header',
  ])('rejects browser-controlled or invalid header %s', (name) => {
    const d = draft()
    d.headers = [row(name, 'value')]
    expect(errors(d)).toContain('invalid-header')
  })
  it('rejects header injection, duplicate/incompatible media types, nameless rows, and GET bodies', () => {
    const d = draft()
    d.headers = [row('X-Test', 'a\r\nb')]
    expect(errors(d)).toContain('invalid-header')
    d.headers = [row('Content-Type', 'text/plain'), row('content-type', 'text/html')]
    d.activeBodyKind = 'json'
    d.bodyDrafts.json.text = '{}'
    d.query = [row('', 'value')]
    expect(errors(d)).toEqual(
      expect.arrayContaining([
        'duplicate-content-type',
        'incompatible-content-type',
        'body-not-allowed',
        'missing-name',
      ]),
    )
  })
  it('accepts +json and blocks redirects carrying credentials other than Authorization', () => {
    const d = draft()
    d.headers = [row('Authorization', 'Bearer authored')]
    expect(request(d).redirect).toBe('follow')
    d.headers.push(row('X-Api-Key', 'private'))
    expect(request(d).redirect).toBe('error')
    d.headers = []
    d.credentials = 'include'
    expect(request(d).redirect).toBe('error')
    d.method = 'POST'
    d.activeBodyKind = 'json'
    d.bodyDrafts.json.text = '{}'
    d.headers = [row('Content-Type', 'application/problem+json')]
    expect(compile(d).ok).toBe(true)
  })
  it('bounds response expansion and rejects large files, invalid timeouts and methods', () => {
    const d = draft()
    d.overrides = [row('x', 'a'.repeat(600_000))]
    d.url = '/{{x}}{{x}}'
    expect(errors(d)).toContain('expansion-limit')
    d.url = '/'
    d.timeoutMs = NaN
    expect(errors(d)).toContain('invalid-timeout')
    d.timeoutMs = 30_000
    d.method = 'TRACE' as RequestDraft['method']
    expect(errors(d)).toContain('invalid-method')
    d.method = 'POST'
    d.activeBodyKind = 'binary'
    d.bodyDrafts.binary.fileRef = 'large'
    const result = compile(d, catalog(), new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large'))
    expect(result.ok).toBe(false)
  })
})

it('reports invalid media-type byte strings instead of throwing during Send', () => {
  const d = draft()
  d.method = 'POST'
  d.activeBodyKind = 'text'
  d.bodyDrafts.text.mediaType = 'text/plain;charset=😀'
  expect(errors(d)).toContain('invalid-media-type')
})
