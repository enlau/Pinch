import { expect, test } from './authenticated-test.js'

test('shows the Pinch identity in the document and app header', async ({ page }) => {
  await page.goto('/#/workspace')
  await expect(page).toHaveTitle('Pinch — API Workspace')
  await expect(page.getByRole('link', { name: 'Pinch LOCAL' })).toBeVisible()
})

test('suggests tab names and preserves an inline rename across a saved draft reload', async ({
  page,
}) => {
  await page.goto('/#/workspace')
  const tab = page
    .getByRole('tablist', { name: 'Open requests' })
    .getByRole('tab', { selected: true })
  await expect(tab).toContainText('Untitled Request')
  await page.getByRole('textbox', { name: 'Request URL' }).fill('https://example.com/posts/1')
  await expect(tab).toContainText('GET - posts/1')
  await page.getByRole('combobox', { name: 'HTTP method' }).selectOption('POST')
  await expect(tab).toContainText('POST - posts/1')
  const suggestedWidth = await tab.evaluate(
    (element) => element.closest('.request-tab')!.getBoundingClientRect().width,
  )
  await tab.getByText('POST - posts/1').dblclick()
  const editor = page.getByRole('textbox', { name: 'Rename request tab' })
  await editor.fill('My carefully named endpoint')
  await editor.press('Enter')
  await expect(tab).toContainText('My carefully named endpoint')
  const customWidth = await tab.evaluate(
    (element) => element.closest('.request-tab')!.getBoundingClientRect().width,
  )
  expect(customWidth).toBeGreaterThan(suggestedWidth)
  await page.getByRole('textbox', { name: 'Request URL' }).fill('https://example.com/users/2')
  await expect(tab).toContainText('My carefully named endpoint')
  await page.locator('.persistence-control > summary').click()
  await page.getByRole('checkbox', { name: 'Remember drafts in this browser tab' }).check()
  await expect(page.locator('.persistence-control [role=status]')).toHaveText('Drafts saved')
  await page.reload()
  await expect(
    page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab', { selected: true }),
  ).toContainText('My carefully named endpoint')
})

test('duplicates isolated drafts and reorders with menu, keyboard, and drag controls', async ({
  page,
}) => {
  await page.goto('/#/workspace')
  await page.getByRole('textbox', { name: 'Request URL' }).fill('/original')
  await page.getByRole('button', { name: /^Headers/ }).click()
  await page.getByRole('button', { name: 'Add header', exact: true }).click()
  await page.getByRole('textbox', { name: 'Header name 1' }).fill('X-Original')
  await page.getByRole('textbox', { name: 'Header value 1' }).fill('a')
  await page.getByLabel('Actions for GET - original', { exact: true }).click()
  await page.getByRole('button', { name: 'Duplicate request', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'GET - original copy', exact: true }),
  ).toBeVisible()
  await page.getByRole('textbox', { name: 'Header value 1' }).fill('b')
  await page.getByRole('textbox', { name: 'Request URL' }).fill('/copy')
  const tabs = page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab')
  await tabs.nth(0).click()
  await expect(page.getByRole('textbox', { name: 'Header value 1' })).toHaveValue('a')
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/original')
  await tabs.nth(0).press('Alt+ArrowRight')
  await expect(tabs.nth(0)).toContainText('copy')
  await expect(tabs.nth(1)).toBeFocused()
  await page.getByLabel('Actions for GET - original', { exact: true }).click()
  await page.getByRole('button', { name: 'Move left', exact: true }).click()
  await expect(tabs.nth(1)).toContainText('copy')
  await tabs.nth(1).dragTo(tabs.nth(0), { targetPosition: { x: 5, y: 10 } })
  await expect(tabs.nth(0)).toContainText('copy')
})

test('dirty close supports cancel and selects right neighbor before left', async ({ page }) => {
  await page.goto('/#/workspace')
  await page.getByRole('button', { name: 'New request', exact: true }).click()
  await page.getByRole('textbox', { name: 'Request URL' }).fill('/middle')
  await page.getByRole('button', { name: 'New request', exact: true }).click()
  const tabs = page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab')
  const rightId = await tabs.nth(2).getAttribute('id')
  await tabs.nth(1).click()
  page.once('dialog', (dialog) => dialog.dismiss())
  await tabs.nth(1).press('Delete')
  await expect(tabs).toHaveCount(3)
  page.once('dialog', (dialog) => dialog.accept())
  await tabs.nth(1).press('Delete')
  await expect(tabs).toHaveCount(2)
  await expect(
    page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab', { selected: true }),
  ).toHaveAttribute('id', rightId!)
  await page
    .getByRole('tablist', { name: 'Open requests' })
    .getByRole('tab', { selected: true })
    .press('Delete')
  await expect(tabs).toHaveCount(1)
  await page
    .getByRole('tablist', { name: 'Open requests' })
    .getByRole('tab', { selected: true })
    .press('Delete')
  await expect(page.getByRole('heading', { name: 'Make room for your next idea.' })).toBeVisible()
})

test('server workspace survives reload even when browser-only draft storage is disabled', async ({
  page,
}) => {
  await page.goto('/#/workspace')
  await page.getByRole('textbox', { name: 'Request URL' }).fill('/persisted')
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('combobox', { name: 'Body type' }).selectOption('json')
  await page.getByRole('textbox', { name: 'JSON body' }).fill('{"saved":true}')
  const separator = page.getByRole('separator', { name: 'Resize request and response panels' })
  await separator.focus()
  await separator.press('ArrowDown')
  const ratio = await separator.getAttribute('aria-valuenow')
  await page.getByRole('button', { name: 'Toggle collections sidebar' }).click()
  await page.locator('.persistence-control > summary').click()
  await page.getByRole('checkbox', { name: 'Remember drafts in this browser tab' }).check()
  await expect(page.locator('.persistence-control [role=status]')).toHaveText('Drafts saved')
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/persisted')
  await expect(page.getByRole('textbox', { name: 'JSON body' })).toHaveValue('{"saved":true}')
  await expect(separator).toHaveAttribute('aria-valuenow', ratio!)
  await expect(page.getByRole('complementary', { name: 'Workspace sidebar' })).toHaveCount(0)
  await page.locator('.persistence-control > summary').click()
  await page.getByRole('checkbox', { name: 'Remember drafts in this browser tab' }).uncheck()
  await expect(page.locator('.persistence-control [role=status]')).toHaveText('Session only')
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/persisted')
})

test('copied browser sessions share the latest authenticated server snapshot', async ({
  page,
  context,
}) => {
  await page.goto('/#/workspace')
  await page.getByRole('textbox', { name: 'Request URL' }).fill('/first-window')
  await page.locator('.persistence-control > summary').click()
  await page.getByRole('checkbox', { name: 'Remember drafts in this browser tab' }).check()
  await expect(page.locator('.persistence-control [role=status]')).toHaveText('Drafts saved')
  const preference = await page.evaluate(() => sessionStorage.getItem('pinch:workspace-session:v2'))
  const other = await context.newPage()
  await other.addInitScript((value) => {
    if (value) sessionStorage.setItem('pinch:workspace-session:v2', value)
  }, preference)
  await other.goto('/#/workspace')
  await expect(other.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/first-window')
  const saved = other.waitForResponse(
    (response) =>
      response.url().endsWith('/studio/snapshot') &&
      response.request().method() === 'PUT' &&
      response.ok(),
  )
  await other.getByRole('textbox', { name: 'Request URL' }).fill('/second-window')
  await saved
  await expect(other.locator('.persistence-control [role=status]')).toHaveText('Drafts saved')
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue('/second-window')
})

test('restores a saved draft when its session preference still uses the previous name', async ({
  page,
}) => {
  await page.goto('/#/workspace')
  await page.getByRole('textbox', { name: 'Request URL' }).fill('/saved-before-renaming')
  await page.locator('.persistence-control > summary').click()
  await page.getByRole('checkbox', { name: 'Remember drafts in this browser tab' }).check()
  await expect(page.locator('.persistence-control [role=status]')).toHaveText('Drafts saved')
  await page.evaluate(() => {
    const preference = sessionStorage.getItem('pinch:workspace-session:v2')
    if (!preference) throw new Error('Expected a saved draft preference')
    sessionStorage.setItem('requestcraft:draft-session:v1', preference)
    sessionStorage.removeItem('pinch:workspace-session:v2')
  })

  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue(
    '/saved-before-renaming',
  )
  expect(
    await page.evaluate(() => sessionStorage.getItem('pinch:workspace-session:v2')),
  ).not.toBeNull()
  expect(
    await page.evaluate(() => sessionStorage.getItem('requestcraft:draft-session:v1')),
  ).toBeNull()
})
