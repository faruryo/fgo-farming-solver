// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  FarmingHistoryChart,
  deriveStockMeta,
  countPointsByPeriod,
  resolvePeriod,
  isPartialSolve,
  countExcludedPartials,
  HistoryItem,
} from './FarmingHistoryChart'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string, opts?: Record<string, string | number>) => {
      const template = typeof fallback === 'string' ? fallback : _key
      if (!opts) return template
      const entries = new Map(Object.entries(opts))
      return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(entries.get(name) ?? ''))
    },
  }),
}))

describe('deriveStockMeta', () => {
  it('correctly compares SQLite UTC dates to determine most recent entry', () => {
    const history: HistoryItem[] = [
      {
        id: '1',
        objective: 'ap',
        total_ap: 100,
        total_lap: 10,
        stock_included: 0,
        created_at: '2026-05-24 03:00:00', // older
      },
      {
        id: '2',
        objective: 'ap',
        total_ap: 200,
        total_lap: 20,
        stock_included: 1,
        created_at: '2026-05-24 15:00:00', // newer (stock)
      },
    ]

    const meta = deriveStockMeta(history)
    expect(meta.bothExist).toBe(true)
    expect(meta.defaultFilter).toBe('stock')
  })

  it('correctly handles ISO format dates', () => {
    const history: HistoryItem[] = [
      {
        id: '1',
        objective: 'ap',
        total_ap: 100,
        total_lap: 10,
        stock_included: 1,
        created_at: '2026-05-24T15:00:00Z',
      },
      {
        id: '2',
        objective: 'ap',
        total_ap: 200,
        total_lap: 20,
        stock_included: 0,
        created_at: '2026-05-25T01:00:00Z', // newer (normal)
      },
    ]

    const meta = deriveStockMeta(history)
    expect(meta.bothExist).toBe(true)
    expect(meta.defaultFilter).toBe('normal')
  })
})

describe('countPointsByPeriod / resolvePeriod', () => {
  const now = new Date('2026-11-03T00:00:00Z')
  const item = (id: string, created_at: string, total_ap = 100): HistoryItem => ({
    id, objective: 'ap', total_ap, total_lap: 10, created_at,
  })

  it('直近3ヶ月に記録が無く、1年以内に2点あれば1年を選ぶ', () => {
    const history = [item('1', '2026-02-01T00:00:00Z'), item('2', '2026-06-01T00:00:00Z')]
    const counts = countPointsByPeriod(history, now)
    expect(Object.fromEntries(counts)).toEqual({ '1m': 0, '3m': 0, '6m': 1, '1y': 2, all: 2 })
    expect(resolvePeriod('3m', counts)).toBe('1y')
  })

  it('選んだ期間に2点以上あればそのまま', () => {
    const history = [item('1', '2026-10-20T00:00:00Z'), item('2', '2026-10-30T00:00:00Z')]
    expect(resolvePeriod('6m', countPointsByPeriod(history, now))).toBe('6m')
  })

  it('total_ap が0の履歴は数えない。どの期間も2点未満なら選んだまま', () => {
    const history = [item('1', '2026-10-20T00:00:00Z'), item('2', '2026-10-30T00:00:00Z', 0)]
    const counts = countPointsByPeriod(history, now)
    expect(counts.get('all')).toBe(1)
    expect(resolvePeriod('3m', counts)).toBe('3m')
  })
})

describe('FarmingHistoryChart の期間ボタン', () => {
  const item = (id: string, created_at: string, total_ap = 100): HistoryItem => ({
    id, objective: 'ap', total_ap, total_lap: 10, created_at,
  })
  const insufficient = 'この期間は記録が1件以下です'

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-03T00:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  it('どの期間も2点未満なら、メッセージと押せない期間ボタンを出す', () => {
    render(<FarmingHistoryChart history={[item('1', '2026-10-30T00:00:00Z'), item('2', '2026-10-20T00:00:00Z', 0)]} />)
    expect(screen.getByText('履歴が不足しているためグラフを表示できません')).toBeTruthy()
    for (const label of ['1ヶ月', '3ヶ月', '6ヶ月', '1年', '全期間']) {
      const button = screen.getByRole<HTMLButtonElement>('button', { name: label })
      expect(button.disabled).toBe(true)
      expect(button.title).toBe(insufficient)
    }
  })

  it('3ヶ月が2点未満なら2点以上ある最短の期間を選び、2点未満の期間は押せない', async () => {
    render(<FarmingHistoryChart history={[item('1', '2026-02-01T00:00:00Z'), item('2', '2026-06-01T00:00:00Z')]} />)
    expect(screen.queryByText('履歴が不足しているためグラフを表示できません')).toBeNull()
    const byLabel = (label: string) => screen.getByRole<HTMLButtonElement>('button', { name: label })
    expect(byLabel('1年').style.background).toBe('var(--gold)')
    expect(byLabel('1ヶ月').disabled).toBe(true)
    expect(byLabel('3ヶ月').disabled).toBe(true)
    expect(byLabel('6ヶ月').disabled).toBe(true)
    expect(byLabel('全期間').disabled).toBe(false)

    await userEvent.click(byLabel('全期間'))
    expect(byLabel('全期間').style.background).toBe('var(--gold)')
  })

  it('親が history を差し替えると数え直し、初めに選んだ3ヶ月が足りればそこへ戻る', () => {
    const { rerender } = render(<FarmingHistoryChart history={[item('1', '2026-02-01T00:00:00Z'), item('2', '2026-06-01T00:00:00Z')]} />)
    const byLabel = (label: string) => screen.getByRole<HTMLButtonElement>('button', { name: label })
    expect(byLabel('1年').style.background).toBe('var(--gold)')

    rerender(<FarmingHistoryChart history={[item('3', '2026-09-01T00:00:00Z'), item('4', '2026-09-15T00:00:00Z')]} />)
    expect(byLabel('3ヶ月').style.background).toBe('var(--gold)')
    expect(byLabel('3ヶ月').disabled).toBe(false)
    expect(byLabel('1ヶ月').disabled).toBe(true)
  })
})

describe('部分解のグラフ除外', () => {
  const now = new Date('2026-11-03T00:00:00Z')
  const item = (
    id: string,
    created_at: string,
    total_ap = 1000,
    skipped_items_count?: number | null,
  ): HistoryItem => ({
    id,
    objective: 'both',
    total_ap,
    total_lap: 30,
    created_at,
    skipped_items_count,
  })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
  })
  afterEach(() => vi.useRealTimers())

  it('isPartialSolve は skipped_items_count > 0 のみ true を返す', () => {
    expect(isPartialSolve(item('1', '2026-10-01T00:00:00Z', 1000, undefined))).toBe(false)
    expect(isPartialSolve(item('2', '2026-10-01T00:00:00Z', 1000, null))).toBe(false)
    expect(isPartialSolve(item('3', '2026-10-01T00:00:00Z', 1000, 0))).toBe(false)
    expect(isPartialSolve(item('4', '2026-10-01T00:00:00Z', 1000, 1))).toBe(true)
    expect(isPartialSolve(item('5', '2026-10-01T00:00:00Z', 1000, 3))).toBe(true)
  })

  it('countExcludedPartials は total_ap > 0 の部分解のみ数える', () => {
    const history = [
      item('1', '2026-10-01T00:00:00Z', 30000, 0),
      item('2', '2026-10-10T00:00:00Z', 8000, 2),
      item('3', '2026-10-15T00:00:00Z', 0, 2), // 全除外(AP 0)はもともとグラフ対象外
      item('4', '2026-10-20T00:00:00Z', 9000, 1),
    ]
    expect(countExcludedPartials(history)).toBe(2)
  })

  it('countPointsByPeriod は部分解をグラフ対象点数に含めない', () => {
    const history = [
      item('1', '2026-10-10T00:00:00Z', 30000, 0),
      item('2', '2026-10-20T00:00:00Z', 8000, 2),
      item('3', '2026-10-25T00:00:00Z', 7000, 1),
    ]
    const counts = countPointsByPeriod(history, now)
    expect(counts.get('1m')).toBe(1)
    expect(counts.get('all')).toBe(1)
  })

  it('部分解が混在する場合は除外件数の注記を表示し、通常解のみの場合は表示しない', () => {
    const withPartial = [
      item('1', '2026-10-01T00:00:00Z', 35000, 0),
      item('2', '2026-10-10T00:00:00Z', 8000, 2),
      item('3', '2026-10-20T00:00:00Z', 30000, 0),
      item('4', '2026-10-25T00:00:00Z', 9000, 1),
    ]
    const { rerender } = render(<FarmingHistoryChart history={withPartial} />)
    expect(screen.getByText('一部素材を除いて計算した 2件は、推移グラフ・予測に含めていません')).toBeTruthy()
    expect(screen.queryByText('履歴が不足しているためグラフを表示できません')).toBeNull()

    const fullOnly = [
      item('1', '2026-10-01T00:00:00Z', 35000, 0),
      item('3', '2026-10-20T00:00:00Z', 30000, 0),
    ]
    rerender(<FarmingHistoryChart history={fullOnly} />)
    expect(screen.queryByText(/一部素材を除いて計算した.*含めていません/)).toBeNull()
  })

  it('通常解が1件以下で部分解のみ残る場合はデータ不足表示と除外注記を両方表示する', () => {
    const history = [
      item('1', '2026-10-01T00:00:00Z', 35000, 0),
      item('2', '2026-10-10T00:00:00Z', 8000, 2),
      item('3', '2026-10-20T00:00:00Z', 9000, 1),
    ]
    render(<FarmingHistoryChart history={history} />)
    expect(screen.getByText('履歴が不足しているためグラフを表示できません')).toBeTruthy()
    expect(screen.getByText('一部素材を除いて計算した 2件は、推移グラフ・予測に含めていません')).toBeTruthy()
  })
})
