import { expect, test, type Page } from '@playwright/test'

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  await page.goto('./')
  await expect(metric(page, 'Mid-price')).toHaveText(/^\d+\.\d{3}$/)
})

test.afterEach(() => {
  expect(problems).toEqual([])
})

const metric = (page: Page, label: string) =>
  page.locator('dl > div').filter({ has: page.locator('dt', { hasText: label }) }).locator('dd').first()
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const number = async (page: Page, label: string) =>
  Number((await metric(page, label).innerText()).replace('−', '-').replace(/[^\d.-]/g, ''))
const allMetrics = (page: Page) => page.locator('header dd').allInnerTexts()

async function startPaused(page: Page) {
  await button(page, 'Pause').click()
  await button(page, 'Reset session').click()
  await expect(metric(page, 'Mid-price')).toHaveText('100.000')
  await expect(metric(page, 'Total P&L')).toHaveText('$0.00')
}

test('plays, pauses and steps', async ({ page }) => {
  await expect(button(page, /Step/)).toBeDisabled()
  await button(page, 'Pause').click()
  await page.waitForTimeout(300)
  const paused = await allMetrics(page)
  await page.waitForTimeout(400)
  expect(await allMetrics(page)).toEqual(paused)
  for (let i = 0; i < 15; i++) await button(page, /Step/).click()
  await expect.poll(() => allMetrics(page)).not.toEqual(paused)
})

test('replays the same session after a reset', async ({ page }) => {
  const play = async () => {
    await startPaused(page)
    for (let i = 0; i < 40; i++) await button(page, /Step/).click()
    await page.waitForTimeout(300)
    const result = await allMetrics(page)
    await button(page, 'Play').click()
    return result
  }
  expect(await play()).toEqual(await play())
})

test('a news shock moves fair value but not the public price', async ({ page }) => {
  await startPaused(page)
  await expect(metric(page, 'Fair value')).toHaveText('Hidden')
  await button(page, 'Reveal fair value').click()
  await expect(metric(page, 'Fair value')).toHaveText('100.000')
  await button(page, 'News shock +2%').click()
  await expect(metric(page, 'Fair value')).toHaveText('102.000')
  await expect(metric(page, 'Mid-price')).toHaveText('100.000')
  await button(page, 'News shock −2%').click()
  await expect(metric(page, 'Fair value')).toHaveText('99.960')
})

test('the flash crash ruins the naive bot and not the other one', async ({ page }) => {
  const runCrash = async () => {
    await button(page, /Flash Crash/).click()
    await page.waitForTimeout(12_000)
    return number(page, 'Total P&L')
  }
  await button(page, '20x').click()
  const naive = await runCrash()
  await button(page, /Avellaneda-Stoikov/).click()
  const skewed = await runCrash()
  expect(naive).toBeLessThan(-2_000)
  expect(skewed).toBeGreaterThan(naive)
})

test('presets set the sliders, and the latency trap picks the naive strategy', async ({ page }) => {
  await button(page, /Avellaneda-Stoikov/).click()
  await expect(page.getByLabel(/Risk aversion/)).toBeEnabled()
  await button(page, /Latency Arbitrage Trap/).click()
  await expect(button(page, /Naive symmetric/)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel(/Risk aversion/)).toBeDisabled()
  await expect(page.getByLabel(/Quote latency/)).toHaveValue('5')
  await expect(button(page, /Latency Arbitrage Trap/)).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel(/Quote latency/).press('ArrowLeft')
  await expect(button(page, /Latency Arbitrage Trap/)).toHaveAttribute('aria-pressed', 'false')
})

test('the ladder marks both of the bot orders', async ({ page }) => {
  await startPaused(page)
  await expect(page.getByTestId('ladder').getByText('Bot 500')).toHaveCount(2)
})

test('the bot tag stays on one line beside a deep queue', async ({ page }) => {
  await button(page, /Avellaneda-Stoikov/).click()
  await button(page, '20x').click()
  const tallest = await page.evaluate(() => new Promise<number>((resolve) => {
    let height = 0
    const end = performance.now() + 6_000
    const sample = () => {
      for (const tag of document.querySelectorAll('[data-testid="ladder"] .bg-maker')) {
        height = Math.max(height, tag.getBoundingClientRect().height)
      }
      if (performance.now() < end) requestAnimationFrame(sample)
      else resolve(height)
    }
    sample()
  }))
  expect(tallest).toBeGreaterThan(0)
  expect(tallest).toBeLessThan(20)
})

test('the seed field restarts on valid input and ignores the rest', async ({ page }) => {
  await startPaused(page)
  const seed = page.getByLabel('Random seed', { exact: true })
  await seed.fill('abc')
  await seed.press('Enter')
  await expect(seed).toHaveValue('2027')
  await seed.fill('31')
  await seed.press('Enter')
  await expect(seed).toHaveValue('31')
})

test('the methodology drawer opens, closes on Escape and returns focus', async ({ page }) => {
  await button(page, 'How this works').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('math')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(button(page, 'How this works')).toBeFocused()
})

test('reports a crashed worker and recovers on restart', async ({ page }) => {
  await page.route('**/simulation-worker*.js', (route) => route.fulfill({
    contentType: 'text/javascript', body: 'throw new Error("broken on purpose")',
  }))
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('broken on purpose')
  await page.unroute('**/simulation-worker*.js')
  await button(page, 'Restart').click()
  await expect(page.getByRole('alert')).toBeHidden()
  await expect(metric(page, 'Mid-price')).toHaveText(/^\d+\.\d{3}$/)
  problems = problems.filter((problem) => !problem.includes('broken on purpose'))
})

for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080]] as const) {
  test(`fits ${width}x${height} without scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const overflow = await page.evaluate(() => {
      const root = document.documentElement
      const panel = document.querySelector('aside')!
      return {
        x: root.scrollWidth - root.clientWidth,
        y: root.scrollHeight - root.clientHeight,
        controls: panel.scrollHeight - panel.clientHeight,
      }
    })
    expect(overflow).toEqual({ x: 0, y: 0, controls: 0 })
  })
}

test('stacks without sideways scrolling on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)
})

test('holds its frame rate at 20x with a full chart', async ({ page }) => {
  await button(page, '20x').click()
  await page.waitForTimeout(16_000)
  const gaps = await page.evaluate(() => new Promise<number[]>((resolve) => {
    const times: number[] = []
    const record = (time: number) => {
      times.push(time)
      if (times.length <= 300) requestAnimationFrame(record)
      else resolve(times.slice(1).map((value, i) => value - times[i]!))
    }
    requestAnimationFrame(record)
  }))
  const average = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length
  const slow = gaps.filter((gap) => gap > 34).length
  console.log(`average ${(1000 / average).toFixed(1)} FPS, ${slow} of 300 frames over 34 ms`)
  expect(1000 / average).toBeGreaterThan(55)
})
