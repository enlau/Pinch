import { expect, test } from './authenticated-test.js'

test('hash routes retain draft state through navigation and browser history', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/#/workspace')
  await expect(page.getByRole('heading', { name: 'Untitled Request' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Request URL' }).fill('/users')
  await page.getByRole('link', { name: 'Configure environments' }).click()
  await expect(page.getByRole('heading', { name: 'Environments', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/users')
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'Environments', exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('deep links and unknown routes recover without server rewrites', async ({ page }) => {
  await page.goto('/#/environments')
  await expect(page.getByRole('heading', { name: 'Environments', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'API connection' })).toBeVisible()
  await page.goto('/#/not-a-route')
  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Untitled Request' })).toBeVisible()
})

test('keyboard request navigation and mobile layout remain usable', async ({ page }) => {
  await page.goto('/#/workspace')
  await page.getByRole('button', { name: 'New request', exact: true }).click()
  const tabs = page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab')
  await tabs.nth(1).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(tabs.nth(0)).toBeFocused()
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
})
