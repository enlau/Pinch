import { vi } from 'vitest'

export function installAuthenticatedApi() {
  sessionStorage.setItem('pinch:auth-token:v1', 'unit-fixture-token')
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/auth/me'))
      return Response.json({
        data: { id: 'fixture-user', name: 'Fixture User', email: 'fixture@example.test' },
      })
    if (url.pathname.endsWith('/workspaces'))
      return Response.json({ data: [], meta: { next_cursor: null } })
    throw new Error(`Unexpected API request: ${url.pathname}`)
  })
}
