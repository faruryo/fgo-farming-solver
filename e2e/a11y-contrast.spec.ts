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
  '/material',
  '/material/saber',
  '/material/class-score',
  '/material/class-score/saber',
  '/material/result',
  '/quests',
  '/servants',
  '/servants/100100',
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
