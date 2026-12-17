import type { Page } from '@playwright/test'
import { expect, test } from './authenticated-test.js'
const fixture = 'http://127.0.0.1:4181'
async function send(page: Page, path: string) {
  await page.getByRole('textbox', { name: 'Request URL' }).fill(`${fixture}${path}`)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'complete · HTTP' })).toBeVisible()
}
test.beforeEach(async ({ page }) => {
  await page.goto('/#/workspace')
})
test('large JSON stays virtualized with accessible keyboard focus and worker timing', async ({
  page,
}) => {
  await send(page, '/json-tree')
  await page.getByRole('button', { name: 'JSON tree', exact: true }).click()
  const tree = page.getByRole('tree', { name: 'JSON response' })
  await expect(tree).toBeVisible()
  await expect(page.getByText('10,001 visible tree rows', { exact: false })).toBeVisible()
  expect(await page.getByRole('treeitem').count()).toBeLessThanOrEqual(32)
  await tree.focus()
  await tree.press('End')
  await expect(page.locator('[role=treeitem][aria-selected=true]')).toHaveAttribute(
    'data-pointer',
    '/9999',
  )
  await expect(page.locator('[role=treeitem][aria-selected=true]')).toBeInViewport()
  await tree.press('ArrowRight')
  await expect(page.locator('[data-pointer="/9999"]')).toHaveAttribute('aria-expanded', 'true')
  await tree.press('ArrowRight')
  await expect(page.locator('[role=treeitem][aria-selected=true]')).toHaveAttribute(
    'data-pointer',
    '/9999/id',
  )
  await tree.press('ArrowLeft')
  await expect(page.locator('[role=treeitem][aria-selected=true]')).toHaveAttribute(
    'data-pointer',
    '/9999',
  )
  await page.getByRole('button', { name: 'Timing', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Request timing milestones' })).toContainText(
    'Worker parse',
  )
  const parsed = page.locator('.timing-row').filter({ hasText: 'Worker parse' })
  await expect(parsed).not.toContainText('Unavailable')
  await page.getByRole('button', { name: 'JSON tree', exact: true }).click()
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.getByRole('separator', { name: 'Resize request and response panels' }).press('Home')
  await tree.press('Home')
  await expect(page.locator('[role=treeitem][aria-selected=true]')).toHaveAttribute(
    'data-pointer',
    '',
  )
  await page.getByRole('button', { name: 'Raw body', exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'docs/previews/ticket-4-json-tree.png', fullPage: true })
})
test('pointer escaping, precision notice, parse fallback and complete 10 MiB payloads', async ({
  page,
}) => {
  await send(page, '/json-keys')
  await page.getByRole('button', { name: 'JSON tree', exact: true }).click()
  await page.locator('[data-pointer="/a~1b"]').click()
  await page.locator('[data-pointer="/a~1b/~0"]').click()
  await expect(page.locator('[data-pointer="/a~1b/~0/"]')).toContainText('true')
  await expect(page.getByText(/large numbers may lose precision/)).toBeVisible()
  await send(page, '/invalid-json')
  await expect(page.getByRole('alert')).toContainText('cannot be indexed as JSON')
  await page.getByRole('button', { name: 'Raw body', exact: true }).click()
  await expect(page.getByLabel('Response body', { exact: true })).toContainText('{broken')
  await send(page, '/json-max')
  await page.getByRole('button', { name: 'JSON tree', exact: true }).click()
  await expect(page.locator('[data-pointer="/payload"]')).toBeVisible()
  await expect(page.getByText('10,485,760 bytes · Complete', { exact: false })).toBeVisible()
})
test('empty, binary, Unicode and oversized responses keep authoritative raw fallbacks', async ({
  page,
}) => {
  await send(page, '/empty')
  await expect(page.getByLabel('Response body', { exact: true })).toHaveText('(empty body)')
  await expect(page.getByRole('button', { name: 'JSON tree' })).toBeDisabled()
  await page.getByLabel('HTTP method').selectOption('HEAD')
  await send(page, '/echo')
  await expect(page.getByLabel('Response body', { exact: true })).toHaveText('(empty body)')
  await page.getByLabel('HTTP method').selectOption('GET')
  await send(page, '/binary')
  await expect(page.getByLabel('Response body', { exact: true })).toContainText('Binary body')
  await send(page, '/unicode')
  await expect(page.getByLabel('Response body', { exact: true })).toContainText('😀é')
  await page.getByRole('textbox', { name: 'Request URL' }).fill(`${fixture}/oversize`)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Request failed' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'JSON tree' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Download partial body' })).toBeVisible()
})
test('previous response remains labelled during a new fetch; profiles exclude other endpoints', async ({
  page,
}) => {
  await send(page, '/echo')
  await send(page, '/echo')
  await page.getByRole('textbox', { name: 'Request URL' }).fill(`${fixture}/slow`)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Previous completed response.', { exact: false })).toBeVisible()
  await expect(page.getByLabel('Response body', { exact: true })).toContainText('/echo')
  await expect(page.getByRole('status').filter({ hasText: 'complete · HTTP 200' })).toBeVisible()
  await page.getByRole('button', { name: 'Performance', exact: true }).click()
  await expect(page.getByText('1 samples', { exact: true })).toBeVisible()
  const options = await page.getByLabel('Profile request group').locator('option').allTextContents()
  const echo = options.find((o) => o.includes('/echo'))!
  await page.getByLabel('Profile request group').selectOption({ label: echo })
  await expect(page.getByText('2 samples', { exact: true })).toBeVisible()
  await page.getByLabel('Profile status filter').selectOption('5xx')
  await expect(page.getByText('0 samples', { exact: true })).toBeVisible()
  await page.getByLabel('Profile status filter').selectOption('http')
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.getByRole('separator', { name: 'Resize request and response panels' }).press('Home')
  await page.screenshot({ path: 'docs/previews/ticket-4-performance.png', fullPage: true })
})

test('million-element arrays use a bounded scroll rail and keep the final row reachable', async ({
  page,
}) => {
  await send(page, '/json-wide')
  await page.getByRole('button', { name: 'JSON tree', exact: true }).click()
  const tree = page.getByRole('tree')
  await expect(tree).toBeVisible()
  await tree.press('End')
  const selected = page.locator('[role=treeitem][aria-selected=true]')
  await expect(selected).toHaveAttribute('data-pointer', '/999999')
  await expect(selected).toBeInViewport()
  expect(await page.getByRole('treeitem').count()).toBeLessThanOrEqual(32)
  await tree.press('Home')
  await expect(selected).toHaveAttribute('data-pointer', '')
  await expect(selected).toBeInViewport()
})
