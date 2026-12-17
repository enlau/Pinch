import { test, expect } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
// This type import shares the benchmark-only API without importing or exposing it in the app.
import type {} from '../performance/benchmark-contract.js'
const percentile = (values: number[], p: number) =>
  [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)] ?? null
test('production reference latency and repeated disposal', async ({ page, browser }) => {
  await page.goto('/performance.html#/workspace')
  await page.evaluate(() => window.pinchBenchmark.seed())
  await expect(page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab')).toHaveCount(
    50,
  )
  const cdp = await page.context().newCDPSession(page)
  const tracing = process.env['PINCH_TRACE'] === '1'
  if (tracing)
    await cdp.send('Tracing.start', {
      categories:
        'toplevel,devtools.timeline,disabled-by-default-devtools.timeline,v8,blink.user_timing',
      transferMode: 'ReturnAsStream',
    })
  await page.evaluate(() => window.pinchBenchmark.begin())
  const dispatchCounts = await page.evaluate(() => {
    window.pinchBenchmark.runFour()
    return window.pinchBenchmark.counts()
  })
  await expect.poll(() => page.evaluate(() => window.pinchBenchmark.completed())).toBe(4)
  await page.getByRole('button', { name: 'JSON tree', exact: true }).click()
  await expect(page.getByRole('tree')).toBeVisible()
  const countsAtPeak = await page.evaluate(() => window.pinchBenchmark.counts())
  const input = page.getByRole('textbox', { name: 'Request URL' })
  await input.press('End')
  await input.pressSequentially('?benchmark=abcdefghijklmnopqrstuvwxyz', { delay: 40 })
  for (let i = 0; i < 30; i++) {
    await page
      .getByRole('tablist', { name: 'Open requests' })
      .getByRole('tab')
      .nth((i + 1) % 2)
      .click()
    await page.waitForTimeout(45)
  }
  const raw = await page.evaluate(() => window.pinchBenchmark.finish())
  expect(raw.input.length).toBeGreaterThanOrEqual(30)
  expect(raw.switches.length).toBe(30)
  if (tracing) {
    const completed = new Promise<string>((resolve) =>
      cdp.once('Tracing.tracingComplete', (event) => resolve(event.stream!)),
    )
    await cdp.send('Tracing.end')
    const handle = await completed
    let trace = ''
    while (true) {
      const chunk = await cdp.send('IO.read', { handle })
      trace += chunk.data
      if (chunk.eof) break
    }
    await cdp.send('IO.close', { handle })
    await writeFile(`${os.tmpdir()}/pinch-performance-trace.json`, trace)
  }
  await cdp.send('Performance.enable')
  const heaps: number[] = []
  for (let cycle = 0; cycle < 6; cycle++) {
    await page.evaluate(() => window.pinchBenchmark.seed(4))
    await page.evaluate(() => window.pinchBenchmark.runFour())
    await expect.poll(() => page.evaluate(() => window.pinchBenchmark.completed())).toBe(4)
    await page.evaluate(() => window.pinchBenchmark.parseFour())
    if (cycle % 2)
      await expect
        .poll(() => page.evaluate(() => window.pinchBenchmark.counts().inspector.ready))
        .toBe(2)
    await page.evaluate(() => window.pinchBenchmark.createUrls())
    expect(await page.evaluate(() => window.pinchBenchmark.counts().responses.objectUrls)).toBe(4)
    await page.evaluate(() => window.pinchBenchmark.clear())
    await expect(page.getByRole('tablist', { name: 'Open requests' }).getByRole('tab')).toHaveCount(
      0,
    )
    await expect
      .poll(() => page.evaluate(() => window.pinchBenchmark.counts().executions.running))
      .toBe(0)
    const counts = await page.evaluate(() => window.pinchBenchmark.counts())
    expect(counts).toMatchObject({
      tabs: 0,
      files: 0,
      responses: { entries: 0, bytes: 0, objectUrls: 0, subscribers: 0 },
      inspector: { jobs: 0, workers: 0, subscribers: 0 },
      executions: { owned: 0, queued: 0, running: 0 },
    })
    await expect.poll(() => page.workers().length).toBe(0)
    await cdp.send('HeapProfiler.collectGarbage')
    const metrics = await cdp.send('Performance.getMetrics')
    heaps.push(metrics.metrics.find((m) => m.name === 'JSHeapUsedSize')!.value)
  }
  const report = {
    at: new Date().toISOString(),
    hardware: {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpu: os.cpus()[0]?.model,
      logicalCpus: os.cpus().length,
      memoryGiB: os.totalmem() / 1024 ** 3,
    },
    browser: browser.version(),
    mode: 'Vite production build, headless Chromium, no CPU throttling',
    workload: {
      tabs: 50,
      headersPerTab: 30,
      requestJsonBytes: 1_048_576,
      responseObjects: 10_000,
      responseNodes: 30_001,
      visibleTreeRows: 10_001,
      parallelRequests: 4,
    },
    metric:
      'Input/click capture to second requestAnimationFrame (conservative paint-opportunity proxy)',
    dispatchCounts,
    countsAtPeak,
    input: {
      samples: raw.input.length,
      medianMs: percentile(raw.input, 0.5),
      p95Ms: percentile(raw.input, 0.95),
    },
    switches: {
      samples: raw.switches.length,
      medianMs: percentile(raw.switches, 0.5),
      p95Ms: percentile(raw.switches, 0.95),
    },
    longTasks: raw.longTasks,
    postCleanupMainHeapBytes: heaps,
    ...{ raw },
  }
  await writeFile(
    tracing ? 'docs/performance-trace-results.json' : 'docs/performance-results.json',
    JSON.stringify(report, null, 2) + '\n',
  )
  // Enforce cleanup plateau independently of latency targets, which are reported rather than hidden.
  expect(Math.max(...heaps.slice(3)) - Math.min(...heaps.slice(3))).toBeLessThan(5 * 1024 * 1024)
})
