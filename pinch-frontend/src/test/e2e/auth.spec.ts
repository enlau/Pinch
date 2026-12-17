import { expect, test } from '@playwright/test'

test('registers, loads personal collections, signs out, and signs back in', async ({ page }) => {
  let registrationAttempts = 0
  let snapshotRevision = 0
  let snapshot: unknown = null
  await page.route('**/sanctum/csrf-cookie', (route) =>
    route.fulfill({
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': 'http://127.0.0.1:4173',
        'Access-Control-Allow-Credentials': 'true',
      },
    }),
  )
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const headers = {
      'Access-Control-Allow-Origin': 'http://127.0.0.1:4173',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'authorization,content-type,if-match,x-xsrf-token',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
    }
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers })
      return
    }
    if (path.endsWith('/auth/me')) {
      await route.fulfill(
        request.headers()['authorization']
          ? {
              status: 200,
              headers,
              json: { data: { id: 'user-1', name: 'Ada', email: 'ada@example.test' } },
            }
          : { status: 401, headers, json: { status: 401 } },
      )
      return
    }
    if (path.endsWith('/studio/snapshot')) {
      if (request.method() === 'PUT') {
        snapshot = request.postDataJSON().snapshot
        snapshotRevision++
        await route.fulfill({
          status: 200,
          headers,
          json: { data: { revision: snapshotRevision } },
        })
      } else
        await route.fulfill({
          status: 200,
          headers,
          json: { data: { snapshot, revision: snapshotRevision } },
        })
      return
    }
    if (path.endsWith('/auth/register')) {
      registrationAttempts++
      if (registrationAttempts === 1) {
        await route.fulfill({
          status: 422,
          headers,
          json: {
            type: 'about:blank',
            title: 'Unprocessable Content',
            status: 422,
            detail: 'The submitted data is invalid.',
            errors: { password: ['Password must be at least 8 characters.'] },
          },
        })
        return
      }
    }
    const payload =
      path.endsWith('/auth/register') || path.endsWith('/auth/login')
        ? {
            data: {
              user: { id: 'user-1', name: 'Ada', email: 'ada@example.test' },
              token: 'test-session-token',
            },
          }
        : path.endsWith('/auth/logout')
          ? { data: { status: 'signed_out' } }
          : path.endsWith('/workspaces')
            ? {
                data: [
                  {
                    id: 'workspace-1',
                    name: 'Personal workspace',
                    slug: 'personal',
                    lock_version: 1,
                  },
                ],
                meta: { next_cursor: null },
              }
            : path.endsWith('/collections')
              ? {
                  data: [{ id: 'collection-1', name: 'API', position: 1024 }],
                  meta: { next_cursor: null },
                }
              : path.endsWith('/requests')
                ? {
                    data: [
                      {
                        id: 'request-1',
                        name: 'Saved posts',
                        method: 'GET',
                        url_template: '/posts',
                        position: 1024,
                      },
                    ],
                    meta: { next_cursor: null },
                  }
                : path.endsWith('/requests/request-1')
                  ? {
                      data: {
                        id: 'request-1',
                        name: 'Saved posts',
                        definition: {
                          method: 'GET',
                          url_template: '/posts',
                          headers: [{ name: 'X-Source', value: 'database' }],
                          query_params: [],
                          body: { mode: 'none' },
                          options: { timeout_ms: 30000 },
                        },
                      },
                    }
                  : null
    if (!payload) throw new Error(`Unexpected API request: ${path}`)
    await route.fulfill({
      status: path.endsWith('/auth/register') ? 201 : 200,
      headers,
      json: payload,
    })
  })

  await page.goto('/#/workspace')
  await expect(page.getByRole('dialog', { name: 'Welcome back.' })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Open requests' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Create Account' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Ada')
  await page.getByRole('textbox', { name: 'Email' }).fill('ada@example.test')
  await page.getByLabel('Password').fill('short')
  await page.getByRole('button', { name: 'Create Account' }).click()
  await expect(page.getByRole('alert')).toHaveText('Password must be at least 8 characters.')
  await page.getByLabel('Password').fill('correct-horse-123')
  await page.getByRole('button', { name: 'Create Account' }).click()

  const sidebar = page.getByRole('complementary', { name: 'Workspace sidebar' })
  await expect(sidebar.getByRole('group', { name: 'Personal workspace' })).toBeVisible()
  await expect(sidebar.getByRole('group', { name: 'API' })).toBeVisible()
  await sidebar.getByRole('button', { name: /Saved posts/ }).click()
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/posts')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome back.' })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('pinch:auth-token:v1'))).toBeNull()
  await page.getByRole('textbox', { name: 'Email' }).fill('ada@example.test')
  await page.getByLabel('Password').fill('correct-horse-123')
  await page.getByRole('button', { name: 'Sign In', exact: true }).last().click()
  await expect(sidebar.getByRole('button', { name: /Saved posts/ })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab')).toHaveCount(2)
})

test('returns to Sign In when the API rejects an expired session', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('pinch:auth-token:v1', 'expired-later-token')
  })
  let workspaceReads = 0
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const headers = {
      'Access-Control-Allow-Origin': 'http://127.0.0.1:4173',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'authorization,content-type,if-match,x-xsrf-token',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
    }
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers })
      return
    }
    if (path.endsWith('/auth/me')) {
      await route.fulfill({
        status: 200,
        headers,
        json: { data: { id: 'user-1', name: 'Ada', email: 'ada@example.test' } },
      })
      return
    }
    if (path.endsWith('/studio/snapshot')) {
      await route.fulfill(
        request.method() === 'PUT'
          ? { status: 200, headers, json: { data: { revision: 1 } } }
          : { status: 200, headers, json: { data: { snapshot: null, revision: 0 } } },
      )
      return
    }
    workspaceReads++
    await route.fulfill(
      workspaceReads === 1
        ? { status: 200, headers, json: { data: [], meta: { next_cursor: null } } }
        : {
            status: 401,
            headers,
            json: {
              type: 'about:blank',
              title: 'Unauthorized',
              status: 401,
              detail: 'A valid bearer token is required.',
            },
          },
    )
  })

  await page.goto('/#/environments')
  await expect(page.getByRole('heading', { name: 'API connection' })).toBeVisible()
  await expect.poll(() => workspaceReads).toBe(1)
  await page.getByRole('button', { name: 'Check connection' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome back.' })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('pinch:auth-token:v1'))).toBeNull()
})

test('keeps collections separate when switching registered accounts', async ({ page }) => {
  let currentUser: string | null = null
  const snapshots = new Map<string, { snapshot: unknown; revision: number }>()
  const headers = {
    'Access-Control-Allow-Origin': 'http://127.0.0.1:4173',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'content-type,if-match,x-xsrf-token',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  }
  await page.route('**/sanctum/csrf-cookie', (route) => route.fulfill({ status: 204, headers }))
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers })
      return
    }
    if (path.endsWith('/auth/me')) {
      await route.fulfill(
        currentUser
          ? {
              status: 200,
              headers,
              json: {
                data: { id: currentUser, name: currentUser, email: `${currentUser}@example.test` },
              },
            }
          : { status: 401, headers, json: { status: 401 } },
      )
      return
    }
    if (path.endsWith('/auth/register') || path.endsWith('/auth/login')) {
      const body = request.postDataJSON()
      const userId = String(body.email).split('@')[0] ?? ''
      currentUser = userId
      if (path.endsWith('/auth/register'))
        snapshots.set(userId, { snapshot: body.draft_snapshot, revision: 1 })
      await route.fulfill({
        status: path.endsWith('/auth/register') ? 201 : 200,
        headers,
        json: { data: { user: { id: userId, name: userId, email: body.email } } },
      })
      return
    }
    if (path.endsWith('/auth/logout')) {
      currentUser = null
      await route.fulfill({ status: 200, headers, json: { data: { status: 'signed_out' } } })
      return
    }
    if (path.endsWith('/studio/snapshot') && currentUser) {
      const record = snapshots.get(currentUser) ?? { snapshot: null, revision: 0 }
      if (request.method() === 'PUT') {
        const next = { snapshot: request.postDataJSON().snapshot, revision: record.revision + 1 }
        snapshots.set(currentUser, next)
        await route.fulfill({ status: 200, headers, json: { data: { revision: next.revision } } })
      } else await route.fulfill({ status: 200, headers, json: { data: record } })
      return
    }
    throw new Error(`Unexpected account API request: ${path}`)
  })

  await page.goto('/#/workspace')
  const register = async (name: string) => {
    await page.getByRole('tab', { name: 'Create Account' }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill(name)
    await page.getByRole('textbox', { name: 'Email' }).fill(`${name}@example.test`)
    await page.getByLabel('Password').fill('correct-horse-123')
    await page.getByRole('button', { name: 'Create Account' }).click()
  }
  await register('alice')
  const sidebar = page.getByRole('complementary', { name: 'Workspace sidebar' })
  await sidebar.getByRole('button', { name: '+ New Collection' }).click()
  await sidebar.getByRole('textbox', { name: 'New collection name' }).fill('Alice APIs')
  await sidebar.getByRole('textbox', { name: 'New collection name' }).press('Enter')
  await expect(sidebar.getByRole('group', { name: 'Alice APIs' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome back.' })).toBeVisible()
  await register('bob')
  await expect(sidebar.getByRole('group', { name: 'Alice APIs' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('dialog', { name: 'Welcome back.' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Email' }).fill('alice@example.test')
  await page.getByLabel('Password').fill('correct-horse-123')
  await page.getByRole('button', { name: 'Sign In', exact: true }).last().click()
  await expect(sidebar.getByRole('group', { name: 'Alice APIs' })).toBeVisible()
})
