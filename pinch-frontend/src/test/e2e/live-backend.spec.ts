import { expect, test } from './authenticated-test.js'

// Explicitly opt in; the deterministic fixture suite does not depend on a running Laravel app.
const liveUrl = process.env['PINCH_LIVE_URL']
test('Send receives an inspectable response from the explicitly configured live Laravel API', async ({
  page,
}) => {
  test.skip(!liveUrl, 'Set PINCH_LIVE_URL to an existing read-only Laravel endpoint.')
  await page.goto('/#/workspace')
  await page.getByRole('textbox', { name: 'Request URL' }).fill(liveUrl!)
  await page.getByRole('button', { name: /^Headers/ }).click()
  await page.getByRole('button', { name: 'Add header' }).click()
  await page.getByLabel('Header name 1', { exact: true }).fill('Accept')
  await page.getByLabel('Header value 1', { exact: true }).fill('application/json')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'complete · HTTP 401' })).toBeVisible()
  await expect(page.getByLabel('Response body', { exact: true })).toContainText(
    'A valid bearer token is required.',
  )
  await page.getByRole('button', { name: 'JSON tree', exact: true }).click()
  await expect(page.getByRole('tree')).toBeVisible()
  await expect(page.locator('[data-pointer="/status"]')).toContainText('401')
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.getByRole('separator', { name: 'Resize request and response panels' }).press('Home')
  await page.screenshot({ path: 'docs/previews/ticket-4-live-laravel.png', fullPage: true })
})
