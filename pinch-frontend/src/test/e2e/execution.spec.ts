import { Buffer } from 'node:buffer'
import type { Page } from '@playwright/test'
import { test, expect } from './authenticated-test.js'
const fixture = 'http://127.0.0.1:4181'
const body = (page: Page) => page.getByLabel('Response body', { exact: true })
async function send(page: Page, url: string) {
  await page.getByRole('textbox', { name: 'Request URL' }).fill(url)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}
async function header(page: Page, name: string, value: string) {
  await page.getByRole('button', { name: /^Headers/ }).click()
  await page.getByRole('button', { name: 'Add header' }).click()
  const count = await page.getByRole('textbox', { name: /^Header name/ }).count()
  await page.getByRole('textbox', { name: `Header name ${count}`, exact: true }).fill(name)
  await page.getByRole('textbox', { name: `Header value ${count}`, exact: true }).fill(value)
}
test.beforeEach(async ({ page }) => {
  await page.goto('/#/workspace')
})
test('pasting a URL and sending an untitled request updates its tab label', async ({ page }) => {
  const tab = page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab', {
    selected: true,
  })
  await expect(tab).toContainText('Untitled Request')
  await send(page, `${fixture}/comments`)
  await expect(page.getByRole('status').filter({ hasText: 'complete · HTTP 200' })).toBeVisible()
  await expect(tab).toContainText('GET - comments')
})
test('real cross-origin fetch strips Authorization on redirect and never inherits session auth', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'Configure environments' }).click()
  await page.getByRole('button', { name: 'Check connection' }).click()
  await page.goBack()
  await send(page, `${fixture}/echo`)
  await expect(body(page)).toContainText('"path":"/echo"')
  await expect(body(page)).not.toContainText('browser-fixture-token')
  await expect(body(page)).not.toContainText('authorization')
  await header(page, 'Authorization', 'Bearer authored-fixture')
  await send(page, `${fixture}/redirect?case=authorization-${test.info().testId}`)
  await expect(body(page)).toContainText('"port":4182')
  await expect(body(page)).not.toContainText('authored-fixture')
  await expect(body(page)).not.toContainText('authorization"')
})
test('custom API keys fail closed at redirects before the destination receives any request', async ({
  page,
  request,
}) => {
  const key = `key-${test.info().testId}`
  await header(page, 'X-Api-Key', 'custom-secret')
  await send(page, `${fixture}/redirect?case=${key}`)
  await expect(page.getByRole('status').filter({ hasText: 'Request failed' })).toBeVisible()
  const seen = await request.get(`${fixture}/seen?case=${key}`)
  const records: { port: number }[] = await seen.json()
  expect(records.map((record) => record.port)).toEqual([4181])
})
test('unresolved tokens block dispatch and HTTP 500 remains inspectable; denied CORS is visible', async ({
  page,
}) => {
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith(fixture)) sent.push(request.url())
  })
  await send(page, `${fixture}/{{undefined}}`)
  await expect(page.getByRole('alert')).toContainText('Variable is not defined')
  expect(sent).toEqual([])
  await send(page, `${fixture}/error`)
  await expect(page.getByRole('status').filter({ hasText: 'HTTP 500' })).toBeVisible()
  await expect(body(page)).toContainText('"path":"/error"')
  await send(page, `${fixture}/deny`)
  await expect(page.getByRole('alert')).toContainText('CORS')
})
test('Stop and timeout cancel real body streams, preserve partial responses, and allow another Send', async ({
  page,
  request,
}) => {
  const key = `stop-${test.info().testId}`
  await send(page, `${fixture}/stream?case=${key}`)
  await expect(body(page)).toContainText('started')
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'cancelled' })).toBeVisible()
  await expect(page.getByText('Response interrupted. Partial body retained.')).toBeVisible()
  await expect
    .poll(async () => {
      const response = await request.get(`${fixture}/seen?case=${key}`)
      const records: { disconnected?: boolean }[] = await response.json()
      return records[0]?.disconnected
    })
    .toBe(true)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Request timeout').fill('350')
  await send(page, `${fixture}/stream`)
  await expect(page.getByRole('status').filter({ hasText: 'Timed out' })).toBeVisible()
  await expect(body(page)).toContainText('started')
  await send(page, `${fixture}/echo`)
  await expect(page.getByRole('status').filter({ hasText: 'complete · HTTP 200' })).toBeVisible()
})
test('out-of-order tab responses and environment edits stay isolated', async ({ page }) => {
  await send(page, `${fixture}/slow`)
  await page.getByRole('button', { name: 'New request', exact: true }).click()
  await send(page, `${fixture}/echo`)
  await expect(body(page)).toContainText('"path":"/echo"')
  await page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab').first().click()
  await expect(body(page)).toContainText('"path":"/slow"')
  await page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab').nth(1).click()
  await expect(body(page)).toContainText('"path":"/echo"')
  await page.getByRole('link', { name: 'Configure environments' }).click()
  await page.getByLabel('Local environment variable value 1', { exact: true }).fill(fixture)
  await page.goBack()
  await send(page, '{{base_url}}/echo')
  await expect(body(page)).toContainText('"port":4181')
})
test('native multipart builds a boundary and binary bytes are not token-expanded', async ({
  page,
}) => {
  await page.getByLabel('HTTP method').selectOption('POST')
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByLabel('Body type').selectOption('multipart')
  await page.getByRole('button', { name: 'Add file field' }).click()
  await page.getByLabel('Multipart name 1').fill('upload')
  await page.getByLabel('Choose multipart file 1', { exact: true }).setInputFiles({
    name: 'fixture.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('{{bytes_are_literal}}'),
  })
  await send(page, `${fixture}/echo`)
  await expect(body(page)).toContainText('multipart/form-data; boundary=')
  await expect(body(page)).toContainText('{{bytes_are_literal}}')
  await page.getByLabel('Body type').selectOption('binary')
  await page.getByLabel('Choose binary file', { exact: true }).setInputFiles({
    name: 'raw.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('{{binary_literal}}'),
  })
  await send(page, `${fixture}/echo`)
  await expect(body(page)).toContainText('"body":"{{binary_literal}}"')
})

test('JSON variables remain string data, form encoding stays exact, and raw response is visible', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Variables', exact: true }).click()
  await page.getByRole('button', { name: 'Add variable' }).click()
  await page.getByLabel('Variable name 1', { exact: true }).fill('value')
  await page.getByLabel('Variable value 1', { exact: true }).fill('"quoted" 😀')
  await page.getByLabel('HTTP method').selectOption('POST')
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByLabel('Body type').selectOption('json')
  await page.getByLabel('JSON body').fill('{"message":"{{value}}"}')
  await send(page, `${fixture}/echo`)
  await expect(page.getByRole('status').filter({ hasText: 'complete · HTTP 200' })).toBeVisible()
  const echoed: { body: string } = JSON.parse(await body(page).innerText())
  expect(JSON.parse(echoed.body)).toEqual({ message: '"quoted" 😀' })
  await page.screenshot({ path: 'docs/previews/ticket-3-workbench.png', fullPage: true })
  await page.getByLabel('Body type').selectOption('urlencoded')
  for (let i = 1; i <= 2; i++) {
    await page.getByRole('button', { name: 'Add form field' }).click()
    await page.getByLabel(`Form field name ${i}`, { exact: true }).fill('repeat')
    await page.getByLabel(`Form field value ${i}`, { exact: true }).fill(i === 1 ? 'a& b' : '%20')
  }
  await send(page, `${fixture}/echo`)
  await expect(body(page)).toContainText('repeat=a%26+b&repeat=%2520')
})
