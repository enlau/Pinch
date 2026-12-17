import { describe, expect, it } from 'vitest'
import { parseConfig } from './env'

describe('public API configuration', () => {
  it('preserves supplied configuration and exposes canonical browser destination', () => {
    expect(parseConfig('http://127.0.0/api/v1')).toEqual({
      ok: true,
      value: {
        configuredApiBaseUrl: 'http://127.0.0/api/v1',
        apiBaseUrl: 'http://127.0.0.0/api/v1/',
        targetOrigin: 'http://127.0.0.0',
      },
    })
  })
  it.each([
    '',
    '   ',
    '/api',
    'not a URL',
    'ftp://example.test',
    'https://user:secret@example.test',
    'https://example.test/#secret',
    'https://example.test/?token=secret',
  ])('rejects unsafe or ambiguous config %s', (input) => {
    expect(parseConfig(input).ok).toBe(false)
  })
  it('preserves a configured port and base path', () => {
    const result = parseConfig('http://127.0.0.1:8000/api/v1///')
    expect(result.ok && result.value.apiBaseUrl).toBe('http://127.0.0.1:8000/api/v1/')
  })
})
