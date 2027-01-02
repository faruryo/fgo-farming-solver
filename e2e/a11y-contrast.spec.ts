import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const ROUTES = [
  '/',
  '/bond',
  '/cloud',
  '/docs',
  '/news',
  '/LICENSE',
  '/events',
  '/events/80586',
  '/farming',
  '/farming/history',
  '/farming/manual',
  '/items',
  '/items/00',
  '/gacha',
  '/material',
  '/material/saber',
  '/material/class-score',
  '/material/class-score/saber',
  '/material/result',
  '/quests',
  '/servants',
  '/servants/100100',
  '/servants/ranking',
  '/todo',
] as const

type Rgb = readonly [number, number, number]

function parseColor(value: string): Rgb {
  const trimmed = value.trim()
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(trimmed)
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])]
  }
  const raw = trimmed.replace(/^#/, '')
  const hex =
    raw.length === 3 ? `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}` : raw
  const parsed = Number.parseInt(hex, 16)
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255]
}

function relativeLuminance([r, g, b]: Rgb): number {
  const linearize = (channel: number): number => {
    const normalized = channel / 255
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
}

function contrastRatio(first: Rgb, second: Rgb): number {
  const l1 = relativeLuminance(first)
  const l2 = relativeLuminance(second)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function formatViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): string {
  return violations
    .flatMap((violation) =>
      violation.nodes.map(
        (node) => `${violation.id}: ${node.target.join(' ')} — ${node.failureSummary ?? ''}`,
      ),
    )
    .join('\n')
}

test.describe('WCAG 2.2 AA contrast regression', () => {
  test('shared CSS design tokens meet WCAG AA text and non-text contrast ratios', async ({
    page,
  }) => {
    await page.goto('/items/00', { waitUntil: 'load' })
    const tokens = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      return {
        bg: style.getPropertyValue('--bg').trim(),
        bg2: style.getPropertyValue('--bg2').trim(),
        panel: style.getPropertyValue('--panel').trim(),
        panel2: style.getPropertyValue('--panel2').trim(),
        text3: style.getPropertyValue('--text3').trim(),
        gold: style.getPropertyValue('--gold').trim(),
        goldOnDark: style.getPropertyValue('--gold-on-dark').trim(),
        destructive: style.getPropertyValue('--destructive').trim(),
        input: style.getPropertyValue('--input').trim(),
        ring: style.getPropertyValue('--ring').trim(),
      }
    })

    const lightSurfaces = [tokens.bg, tokens.bg2, tokens.panel, tokens.panel2].map(parseColor)
    const headerBg = parseColor('#1e2e4a')
    const navBg = parseColor('#0e1626')
    const white = parseColor('#ffffff')

    for (const surface of lightSurfaces) {
      expect(contrastRatio(parseColor(tokens.text3), surface)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(parseColor(tokens.gold), surface)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(parseColor(tokens.destructive), surface)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(parseColor(tokens.input), surface)).toBeGreaterThanOrEqual(3.0)
      expect(contrastRatio(parseColor(tokens.ring), surface)).toBeGreaterThanOrEqual(3.0)
    }

    expect(contrastRatio(parseColor(tokens.gold), white)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(parseColor(tokens.goldOnDark), headerBg)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(parseColor(tokens.goldOnDark), navBg)).toBeGreaterThanOrEqual(4.5)
    expect(tokens.ring).not.toMatch(/^rgba\(/i)
    expect(contrastRatio(parseColor(tokens.ring), headerBg)).toBeGreaterThanOrEqual(3.0)
  })

  test('html defines static scroll-padding offsets for fixed header and footers', async ({
    page,
  }) => {
    await page.goto('/material', { waitUntil: 'load' })
    const scrollPadding = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      return {
        top: Number.parseFloat(style.scrollPaddingTop),
        bottom: Number.parseFloat(style.scrollPaddingBottom),
      }
    })
    expect(scrollPadding.top).toBeGreaterThanOrEqual(72)
    expect(scrollPadding.bottom).toBeGreaterThanOrEqual(96)
  })

  test('keyboard focus indicators are visible and unclipped on custom controls and inputs', async ({
    page,
  }) => {
    await page.goto('/material', { waitUntil: 'load' })
    await page.locator('.c-class-tab').first().waitFor({ state: 'visible' })

    // Trigger keyboard focus modality so :focus-visible matches programmatic focus moves
    await page.keyboard.press('Tab')

    const inspectFocus = async (selector: string) =>
      page.evaluate((sel) => {
        const el = document.querySelector<HTMLElement>(sel)
        if (!el) return null
        el.focus()
        const style = getComputedStyle(el)
        return {
          matchesFocusVisible: el.matches(':focus-visible'),
          outlineStyle: style.outlineStyle,
          outlineWidth: Number.parseFloat(style.outlineWidth),
          outlineColor: style.outlineColor,
          clipPath: style.clipPath,
        }
      }, selector)

    const classTab = await inspectFocus('.c-class-tab')
    expect(classTab).not.toBeNull()
    if (!classTab) throw new Error('Expected .c-class-tab to exist')
    expect(classTab.matchesFocusVisible).toBe(true)
    expect(classTab.clipPath).toBe('none')
    expect(classTab.outlineStyle).not.toBe('none')
    expect(classTab.outlineWidth).toBeGreaterThanOrEqual(2)

    const calcBtn = await inspectFocus('.c-calc-btn')
    expect(calcBtn).not.toBeNull()
    if (!calcBtn) throw new Error('Expected .c-calc-btn to exist')
    expect(calcBtn.matchesFocusVisible).toBe(true)
    expect(calcBtn.clipPath).toBe('none')
    expect(calcBtn.outlineStyle).not.toBe('none')
    expect(calcBtn.outlineWidth).toBeGreaterThanOrEqual(2)

    // Open global settings panel to inspect .c-global-dd
    await page.locator('.c-global-header').click()
    await page.locator('.c-global-dd').first().waitFor({ state: 'visible' })
    await page.keyboard.press('Tab')
    const globalDd = await inspectFocus('.c-global-dd')
    expect(globalDd).not.toBeNull()
    if (!globalDd) throw new Error('Expected .c-global-dd to exist')
    expect(globalDd.matchesFocusVisible).toBe(true)
    expect(globalDd.outlineStyle).not.toBe('none')
    expect(globalDd.outlineWidth).toBeGreaterThanOrEqual(2)

    // Check /farming for shadcn Input and .c-farming-btn
    await page.goto('/farming', { waitUntil: 'load' })
    await page.locator('[data-slot="input"]').first().waitFor({ state: 'visible' })
    await page.keyboard.press('Tab')

    const inputFocus = await inspectFocus('[data-slot="input"]')
    expect(inputFocus).not.toBeNull()
    if (!inputFocus) throw new Error('Expected [data-slot="input"] to exist')
    expect(inputFocus.matchesFocusVisible).toBe(true)
    expect(inputFocus.outlineStyle).not.toBe('none')
    expect(inputFocus.outlineWidth).toBeGreaterThanOrEqual(2)

    const farmingBtnClipPath = await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('.c-farming-btn')
      return btn ? getComputedStyle(btn).clipPath : null
    })
    expect(farmingBtnClipPath).toBe('none')
  })

  test('tabbing backward near fixed header and footer does not obscure focused controls', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/material', { waitUntil: 'load' })
    await page.locator('.c-servant-card').first().waitFor({ state: 'visible' })

    // Scroll down partway through the servant list, focus an interactive control, and Shift+Tab up
    await page.evaluate(() => window.scrollTo(0, 600))
    const target = page.locator('.c-servant-card button').nth(20)
    await target.focus()
    await page.keyboard.press('Shift+Tab')

    const geometry = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null
      const header = document.querySelector<HTMLElement>('.c-header')
      const footer = document.querySelector<HTMLElement>('.c-calc-footer')
      if (!active || !header || !footer) return null
      const rect = active.getBoundingClientRect()
      const headerRect = header.getBoundingClientRect()
      const footerRect = footer.getBoundingClientRect()
      return {
        top: rect.top,
        bottom: rect.bottom,
        headerBottom: headerRect.bottom,
        footerTop: footerRect.top,
      }
    })

    expect(geometry).not.toBeNull()
    if (!geometry) throw new Error('Expected focused element, header, and footer to exist')
    expect(geometry.bottom).toBeGreaterThan(geometry.headerBottom)
    expect(geometry.top).toBeLessThan(geometry.footerTop)
  })

  for (const route of ROUTES) {
    test(`zero axe-core color-contrast violations on ${route}`, async ({ page }) => {
      await page.goto(route, { waitUntil: 'load' })
      await page.locator('header.c-header').waitFor({ state: 'visible' })

      const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
      expect(results.violations, formatViolations(results.violations)).toEqual([])
    })
  }

  test('zero axe-core color-contrast violations in opened navigation drawer', async ({ page }) => {
    await page.goto('/items/00', { waitUntil: 'load' })
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByText('© CHALDEA PROJECT').waitFor({ state: 'visible' })

    const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
    expect(results.violations, formatViolations(results.violations)).toEqual([])
  })
})
