// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { GachaSection } from './GachaSection'
import type { DashboardGacha } from '../../lib/master-data/types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string, options?: { count?: number }) =>
      (fallback ?? key).replace('{{count}}', String(options?.count)),
  }),
}))

const NOW = 1798729200 // 2027-01-01 0:00 JST
const DAY = 24 * 60 * 60

const gacha = (id: number, name: string, days: number): DashboardGacha => ({
  id,
  name,
  banner: `https://example.com/JP/${id}.png`,
  openedAt: NOW,
  closedAt: NOW + days * DAY,
  pickupServants: [{ id: id * 10, name: `鯖${id}`, rarity: 5, face: 'https://example.com/f.png' }],
})

const PICKUP = gacha(1, '蒼崎橙子ピックアップ召喚', 5)
const BAG_A = gacha(2, '福袋召喚2027(紅･全体宝具【壱】)', 14)
const BAG_B = gacha(3, '2027年お正月はじめまして★5未召喚福袋召喚', 10)

const hrefs = () => screen.queryAllByRole('link').map(a => a.getAttribute('href'))

describe('GachaSection', () => {
  beforeEach(() => {
    vi.setSystemTime(NOW * 1000)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('福袋を1枚にまとめ、いちばん早く終わる福袋の残り時間を出し、ほかの召喚は1種ずつ出す', () => {
    render(<GachaSection gachas={[PICKUP, BAG_A, BAG_B]} />)
    expect(screen.getByText('福袋召喚 2種')).toBeTruthy()
    expect(screen.getByText('あと 10日 0時間')).toBeTruthy()
    expect(screen.queryByText('あと 14日 0時間')).toBeNull()
    expect(hrefs()).toEqual(['/gacha', '/gacha', '/material#svt-10'])
  })

  it('福袋だけのときは1枚だけ出す', () => {
    render(<GachaSection gachas={[BAG_A, BAG_B]} />)
    expect(hrefs()).toEqual(['/gacha', '/gacha'])
  })

  it('終了した福袋は数えず、ほかに召喚が無ければ何も出さない', () => {
    const ended = gacha(4, '福袋召喚2027(白･補助宝具)', 0)
    const { container, rerender } = render(<GachaSection gachas={[BAG_A, ended]} />)
    expect(screen.getByText('福袋召喚 1種')).toBeTruthy()
    rerender(<GachaSection gachas={[ended]} />)
    expect(container.innerHTML).toBe('')
  })

  it('開いたまま終了時刻を過ぎた福袋は、数から外す', () => {
    vi.useFakeTimers({ now: NOW * 1000 })
    const ending = { ...gacha(5, '福袋召喚2027(蒼･補助宝具)', 0), closedAt: NOW + 30 }
    render(<GachaSection gachas={[BAG_A, ending]} />)
    expect(screen.getByText('福袋召喚 2種')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByText('福袋召喚 1種')).toBeTruthy()
  })

  it('福袋が無い時期も、ガチャおすすめへ進むリンクを出す', () => {
    render(<GachaSection gachas={[PICKUP]} />)
    expect(screen.getByRole('link', { name: 'ガチャおすすめで比べる' }).getAttribute('href')).toBe('/gacha')
  })

  it('福袋が無ければ、まとめたカードを出さない', () => {
    render(<GachaSection gachas={[PICKUP]} />)
    expect(hrefs()).toEqual(['/gacha', '/material#svt-10'])
  })
})
