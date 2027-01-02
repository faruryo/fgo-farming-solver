// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import '../../lib/i18n'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import type { DashboardGacha } from '../../lib/master-data/types'
import type { ServantNp, ServantNpData } from '../../lib/servant-np/types'
import GachaPage from './page'

const io = vi.hoisted((): { gachas: unknown[]; np: unknown; quests: unknown } => ({ gachas: [], np: null, quests: null }))
vi.mock('../../hooks/use-dashboard-meta', () => ({
  useDashboardMeta: () => ({ data: { events: [], gachas: io.gachas, updatedAt: 1 }, isLoading: false, error: null }),
}))
vi.mock('../../hooks/use-servant-np', () => ({
  useServantNp: () => ({ data: io.np, quests: io.quests, status: io.np ? 'ready' : 'error' }),
}))

const NOW = Date.parse('2027-01-01T00:00:00+09:00') / 1000
const DAY = 24 * 60 * 60

const np = (atk: number): ServantNp => ({
  name: `鯖${atk}`,
  className: 'saber',
  rarity: 5,
  attribute: 'human',
  atk: [atk],
  attacks: [{ range: 'all', power: [1, 2, 3, 4, 5] }],
  specials: [],
  versus: { np: [], skill: [] },
  party: { boost: 1, charge: 0, card: null },
  support: [],
})
// 1〜3 は手持ち。10 は引けば top3、11 は引いても4位、5 は重ねると上がる所持
const NP_DATA: ServantNpData = {
  servants: { 1: np(3000), 2: np(2000), 3: np(1000), 5: np(1500), 10: np(2500), 11: np(900) },
  affinity: {},
  attributeAffinity: {},
  etag: null,
  updatedAt: '',
}

const summon = (id: number, name: string, targets: [number, number][], days = 5): DashboardGacha => ({
  id,
  name,
  banner: '',
  openedAt: NOW,
  closedAt: NOW + days * DAY,
  pickupServants: targets.map(([svtId, rarity]) => ({
    id: svtId,
    name: `対象${svtId}`,
    rarity,
    face: `https://example.com/${svtId}.png`,
    className: 'saber',
  })),
})
const LOW = summon(1, '低い召喚', [[11, 5]], 1)
const UP = summon(2, '高い\n召喚', [[10, 5], [30, 3]], 9)
const STACK = summon(3, '重ねる召喚', [[5, 4]], 3)
const BAG = summon(4, '福袋召喚2027(紅)', [[11, 5]], 14)

const own = (...ids: number[]) => {
  localStorage.setItem(STORAGE_KEYS.MATERIAL, JSON.stringify(Object.fromEntries(ids.map(id => [id, {}]))))
  localStorage.setItem(STORAGE_KEYS.SERVANT_LEVELS, JSON.stringify(Object.fromEntries(ids.map(id => [id, { npLv: 1 }]))))
}
const open = (gachas: DashboardGacha[]) => {
  io.gachas = gachas
  return render(<GachaPage />)
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const pickupList = () => screen.getByRole('heading', { name: /^召喚の一覧/ }).nextElementSibling as HTMLElement
const order = () =>
  within(pickupList())
    .getAllByRole('heading', { level: 4 })
    .map(h => h.textContent)
const card = (name: string) => within(pickupList()).getByRole('heading', { name }).closest('li') as HTMLElement
const wantButton = (id: number) => `対象${id}（セイバー）がほしい`

beforeEach(() => {
  localStorage.clear()
  vi.setSystemTime(NOW * 1000)
  Element.prototype.scrollIntoView = vi.fn()
  io.np = NP_DATA
  io.quests = null
  own(1, 2, 3, 5)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('ガチャおすすめ: 召喚の種類', () => {
  it('両方あるときは数つきの切り替えを出し、はじめは福袋。選んだ方は次に開いても残る', () => {
    const { unmount } = open([LOW, UP, BAG])
    expect(screen.getByRole('button', { name: '福袋 1種' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('heading', { name: '福袋選び' })).toBeTruthy()
    expect(localStorage.getItem(STORAGE_KEYS.GACHA_TAB)).toBeNull()
    press('ピックアップ召喚 2種')
    expect(screen.queryByRole('heading', { name: '福袋選び' })).toBeNull()
    unmount()
    open([LOW, UP, BAG])
    expect(screen.getByRole('heading', { name: 'ピックアップ召喚' })).toBeTruthy()
  })

  it('福袋が無ければ、前に福袋を選んでいても切り替え無しでピックアップ召喚を出す', () => {
    localStorage.setItem(STORAGE_KEYS.GACHA_TAB, JSON.stringify('bag'))
    open([LOW])
    expect(screen.queryByRole('button', { name: /^福袋 / })).toBeNull()
    expect(screen.getByRole('heading', { name: 'ピックアップ召喚' })).toBeTruthy()
  })

  it('ピックアップ召喚が無ければ、切り替え無しで福袋を出す', () => {
    localStorage.setItem(STORAGE_KEYS.GACHA_TAB, JSON.stringify('pickup'))
    open([BAG])
    expect(screen.queryByRole('button', { name: /^ピックアップ召喚/ })).toBeNull()
    expect(screen.getByRole('heading', { name: '福袋選び' })).toBeTruthy()
  })

  it('どちらも無ければ1文だけ', () => {
    open([summon(9, '対象なし', [])])
    expect(screen.getByText('開催中の召喚はありません。')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('ピックアップ召喚で付けた「ほしい」は福袋にも付き、比べ方は切り替えても残る', () => {
    open([LOW, BAG])
    press('ピックアップ召喚 1種')
    press(wantButton(11))
    press('最終・単体')
    press('福袋 1種')
    expect(screen.getByRole('button', { name: /^対象11（/ }).getAttribute('aria-pressed')).toBe('true')
    press('ピックアップ召喚 1種')
    expect(screen.getByRole('button', { name: '最終・単体' }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('ガチャおすすめ: ピックアップ召喚', () => {
  it('上がる召喚を先に並べ、数と★3の顔を出し、名前の改行は空白にする', () => {
    open([LOW, UP, STACK])
    expect(order()).toEqual(['重ねる召喚', '高い 召喚', '低い召喚'])
    expect(within(card('高い 召喚')).getByText('top3 が上がる 1 / 1騎')).toBeTruthy()
    expect(within(card('低い召喚')).getByText('top3 が上がる 0 / 1騎')).toBeTruthy()
    expect(within(card('高い 召喚')).getByText('対象30')).toBeTruthy()
    expect(within(card('高い 召喚')).queryByRole('button', { name: wantButton(30) })).toBeNull()
    expect(within(card('重ねる召喚')).getByText('最終・全体')).toBeTruthy()
    expect(localStorage.getItem(STORAGE_KEYS.GACHA_WANTED)).toBeNull()
  })

  it('敵のデータがあれば、上がる周回クエストの平均を出し、多い召喚を先にする', () => {
    const enemy = { hp: 1, className: 'rider', attribute: 'human', traits: [] }
    io.quests = [{ id: 1, name: '', group: '', waves: [[enemy, enemy]] }]
    // 5 は人の敵に弱いので、重ねてもこのクエストでは上がらない
    io.np = {
      ...NP_DATA,
      servants: { ...NP_DATA.servants, 5: { ...np(1500), attribute: 'sky' } },
      attributeAffinity: { sky: { human: 0.1 } },
    }
    open([STACK, UP])
    expect(order()).toEqual(['高い 召喚', '重ねる召喚'])
    expect(within(card('高い 召喚')).getByText('上がる周回クエスト 1騎平均 1.0 / 1件')).toBeTruthy()
    expect(within(card('重ねる召喚')).getByText('上がる周回クエスト 1騎平均 0.0 / 1件')).toBeTruthy()
    expect(within(card('重ねる召喚')).getByText('top3 が上がる 1 / 1騎')).toBeTruthy()
  })

  it('手持ちの top3 から、順位の理由のページへ行ける', () => {
    open([UP])
    expect(screen.getByRole('link', { name: '強さの理由を見る（周回の強さランキング）' }).getAttribute('href')).toBe('/servants/ranking')
  })

  it('未所持の騎は「引いて」の文にし、手持ちの top3 も引いて上がる分を数える', () => {
    open([LOW, UP])
    expect(within(card('高い 召喚')).getByText('引いて宝具1なら')).toBeTruthy()
    expect(within(card('低い召喚')).getByText(/引いて宝具1でも、最高で5位/)).toBeTruthy()
    const panel = within(screen.getByRole('region', { name: '手持ちの top3' }))
    expect(panel.getByText('引くと上がる対象：1騎')).toBeTruthy()
  })

  it('印を付けても並びは動かず、「並べ直す」で並べ直して見出しへ移る', () => {
    open([LOW, UP])
    press(wantButton(11))
    expect(order()).toEqual(['高い 召喚', '低い召喚'])
    expect(within(card('低い召喚')).getByText('ほしい 1騎')).toBeTruthy()
    press('並べ直す')
    expect(order()).toEqual(['低い召喚', '高い 召喚'])
    expect(screen.queryByRole('button', { name: '並べ直す' })).toBeNull()
    expect(document.activeElement?.textContent).toBe('召喚の一覧 2種')
  })

  it('比べ方を切り替えると、その場で並べ直す', () => {
    open([LOW, UP])
    expect(order()).toEqual(['高い 召喚', '低い召喚'])
    press('最終・単体')
    expect(order()).toEqual(['低い召喚', '高い 召喚'])
    expect(screen.queryByRole('button', { name: '並べ直す' })).toBeNull()
  })

  it('「重ねなくていい」の騎は、上がる数に入れない', () => {
    open([STACK])
    press('対象5（セイバー）は重ねなくていい')
    expect(screen.getByText('top3 が上がる 0 / 1騎')).toBeTruthy()
  })

  it('所持していたときの「重ねなくていい」が残っていても、未所持なら引いて上がる数に入れる', () => {
    localStorage.setItem(STORAGE_KEYS.LUCKY_BAG_NP_SKIP, JSON.stringify({ 10: true }))
    open([UP])
    expect(card('高い 召喚').textContent).toContain('top3 が上がる 1 / 1騎')
    expect(screen.getAllByText('引くと上がる対象：1騎').length).toBeGreaterThan(0)
  })

  it('宝具のデータが無いときは、未所持の割合で並べて、そう書く', () => {
    io.np = null
    open([STACK, UP, LOW])
    expect(order()).toEqual(['低い召喚', '高い 召喚', '重ねる召喚'])
    expect(screen.getByText(/宝具のデータを読み込めないので/)).toBeTruthy()
    expect(within(card('低い召喚')).getByText('未所持 1騎中1騎')).toBeTruthy()
  })

  it('開いたまま終了時刻を過ぎた召喚は消える', () => {
    vi.useFakeTimers({ now: NOW * 1000 })
    open([{ ...LOW, closedAt: NOW + 30 }, UP])
    expect(order()).toEqual(['高い 召喚', '低い召喚'])
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(order()).toEqual(['高い 召喚'])
    expect(screen.queryByRole('button', { name: '並べ直す' })).toBeNull()
  })
})
