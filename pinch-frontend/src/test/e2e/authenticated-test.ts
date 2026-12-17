import { test as base, expect } from '@playwright/test'

export const test = base.extend({
  page: async ({ page, context }, finish) => {
    const headers = {
      'Access-Control-Allow-Origin': 'http://127.0.0.1:4173',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'authorization,content-type,if-match,x-xsrf-token',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
    }
    let snapshot: unknown = null
    let revision = 0
    await context.addInitScript(() => {
      sessionStorage.setItem('pinch:auth-token:v1', 'browser-fixture-token')
    })
    await context.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: route.request().method() === 'OPTIONS' ? 204 : 200,
        contentType: 'application/json',
        headers,
        body: JSON.stringify({
          data: { id: 'fixture-user', name: 'Fixture User', email: 'fixture@example.test' },
        }),
      }),
    )
    await context.route('**/api/v1/workspaces?**', (route) =>
      route.fulfill({
        status: route.request().method() === 'OPTIONS' ? 204 : 200,
        contentType: 'application/json',
        headers,
        body: JSON.stringify({ data: [], meta: { next_cursor: null } }),
      }),
    )
    await context.route('**/api/v1/studio/snapshot', async (route) => {
      const request = route.request()
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers })
        return
      }
      if (request.method() === 'PUT') {
        if (request.headers()['if-match'] !== `"${revision}"`) {
          await route.fulfill({ status: 412, headers, json: { status: 412 } })
          return
        }
        snapshot = request.postDataJSON().snapshot
        revision++
        await route.fulfill({ status: 200, headers, json: { data: { revision } } })
        return
      }
      await route.fulfill({ status: 200, headers, json: { data: { snapshot, revision } } })
    })
    await finish(page)
  },
})

export { expect }
