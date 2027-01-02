// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import '../../../lib/i18n'
import { STORAGE_KEYS } from '../../../lib/constants/storage-keys'
import type { NpParts, ServantNp, ServantNpData } from '../../../lib/servant-np/types'
import StrengthRankingPage from './page'

const io = vi.hoisted((): { np: unknown; quests: unknown; status: string } => ({ np: null, quests: null, status: 'ready' }))
vi.mock('../../../hooks/use-servant-np', () => ({
  useServantNp: () => ({ data: io.np, quests: io.quests, status: io.status }),
}))

const parts = (np: number, cardSelf: number, cardAlly: number): NpParts => ({
  card: 'quick',
  np: [np, np, np, np, np],
  cardRate: 1,
  classRate: 1,
  attack: { self: 0, ally: 0.4 },
  cardPower: { self: cardSelf, ally: cardAlly },
  npPower: { self: 0.2, essence: 0.8 },
})
const svt = (id: number, np: number, p = parts(np, 0, 1), extra: Partial<ServantNp> = {}): [number, ServantNp] => {
  const power = (essence: number) =>
    p.np.map((n) => n * 1.4 * (1 + p.cardPower.self + p.cardPower.ally) * (1.2 + essence))
  return [
    id,
    {
      name: `鯖${id}`,
      className: 'saber',
      rarity: 5,
      attribute: 'human',
      atk: Array.from({ length: 31 }, () => 12_836),
      attacks: [{ range: 'all', power: power(0), finalPower: power(0.8), parts: p }],
      specials: [],
      versus: { np: [], skill: [] },
      party: { boost: 1.5, charge: 0, card: null },
      support: [],
      ...extra,
    },
  ]
}
// 1 はカード性能アップだけが中央値の 1.25 倍
const SERVANTS = Object.fromEntries([svt(1, 6, parts(6, 0.2, 1.3)), svt(2, 6), svt(3, 6), svt(4, 5), svt(5, 4)])
const NP: ServantNpData = { version: 5, servants: SERVANTS, affinity: {}, attributeAffinity: {}, etag: null, updatedAt: '' }
const pair = [{ hp: 1, className: 'rider', attribute: 'human', traits: [] }, { hp: 1, className: 'rider', attribute: 'human', traits: [] }]
const QUESTS = [{ id: 1, name: '', group: '', waves: [pair] }]

const own = (levels: Record<number, object>) => {
  localStorage.setItem(STORAGE_KEYS.MATERIAL, JSON.stringify(Object.fromEntries(Object.keys(levels).map((id) => [id, {}]))))
  localStorage.setItem(STORAGE_KEYS.SERVANT_LEVELS, JSON.stringify(levels))
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed')
const ranking = () => Array.from(document.querySelectorAll('ol > li > button'), (b) => b.textContent ?? '')
const ids = () => ranking().map((text) => /鯖(\d+)/.exec(text)?.[1])
const open = async () => {
  render(<StrengthRankingPage />)
  await screen.findByRole('button', { name: '強さ' })
}

beforeEach(() => {
  localStorage.clear()
  io.np = NP
  io.quests = QUESTS
  io.status = 'ready'
})

describe('周回の強さ: 強さ', () => {
  it('手持ちを、順位・名前・クラス・宝具Lv・強さ・上位3騎の件数で並べる。ダメージは出さない', async () => {
    own({ 4: { npLv: 2 }, 5: { npLv: 1 } })
    await open()

    expect(pressed('手持ち')).toBe('true')
    expect(pressed('最終・全体')).toBe('true')
    expect(ranking()).toEqual([
      '1鯖4 セイバー・宝具2強さ 100上位3騎 1/1件',
      '2鯖5 セイバー・宝具1強さ 80上位3騎 1/1件',
    ])
  })

  it('全員は上限 Lv と選んだ宝具Lv で比べ、手持ちに印を付ける', async () => {
    own({ 5: { npLv: 5, lv: 120 } })
    await open()
    expect(screen.queryByText(/手持ちの育成は使わず/)).toBeNull()
    press('全員')

    expect(screen.getByText(/手持ちの育成は使わず、どの騎も上限 Lv・フォウくん \+1000/)).toBeInTheDocument()
    expect(ids()).toEqual(['1', '2', '3', '4', '5'])
    expect(ranking().at(-1)).toBe('5鯖5 セイバー・宝具1手持ち強さ 53上位3騎 0/1件')
    press('宝具5')
    expect(ranking().at(-1)).toContain('宝具5')
  })

  it('手持ちが無ければ全員を出し、切り替えは出さない', async () => {
    await open()

    expect(ids()).toHaveLength(5)
    expect(screen.queryByRole('button', { name: '手持ち' })).toBeNull()
    expect(screen.queryByText('手持ち')).toBeNull()
  })

  it('全員は50騎ずつ出す', async () => {
    io.np = { ...NP, servants: Object.fromEntries(Array.from({ length: 60 }, (_, i) => svt(100 + i, 6))) }
    await open()

    expect(ids()).toHaveLength(50)
    press('もっと見る（残り10騎）')
    expect(ids()).toHaveLength(60)
    expect(screen.queryByRole('button', { name: /もっと見る/ })).toBeNull()
  })

  it('押すと、強い理由と7つの内訳が開く', async () => {
    await open()
    const button = screen.getByRole('button', { name: /鯖1 / })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(button)

    expect(button.getAttribute('aria-expanded')).toBe('true')
    const detail = button.nextElementSibling as HTMLElement
    expect(detail).toHaveTextContent('強い理由: カード性能アップ（1.25倍）')
    const cells = within(detail).getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(cells).toEqual([
      '宝具の倍率（カードの補正込み）×6（宝具 600%・Quickの補正 1）1倍',
      '攻撃力16,236（Lv90 12,836・フォウ 1,000・黒の聖杯 2,400）1倍',
      'クラスの補正×11倍',
      '攻撃力アップ×1.4（自分 0%・味方 40%）1倍',
      'カード性能アップ×2.5（自分 20%・味方 130%）1.25倍',
      '宝具威力アップ×2（自分 20%・黒の聖杯 80%）1倍',
      '敵への相性と特攻（平均）×11倍',
    ])
    expect(detail).toHaveTextContent('味方はルーラーのスカサハ＝スカディ2騎の前提です。')
    expect(detail).not.toHaveTextContent('コヤンスカヤ')
  })

  it.each([
    ['Buster だけの騎', [], '味方が付ける特攻は、敵への相性と特攻に入っています。'],
    ['宝具の色が複数ある騎', ['arts' as const], '味方が付ける特攻は計算に入れていません。'],
  ])('味方の特攻を計算に入れたかを書く: %s', async (_, others, text) => {
    const [id, servant] = svt(1, 6, { ...parts(6, 0, 1), card: 'buster' })
    const more = others.map((card) => ({ range: 'one' as const, power: [1], parts: { ...parts(1, 0, 1), card } }))
    io.np = { ...NP, servants: { [id]: { ...servant, attacks: [...servant.attacks, ...more] } } }
    await open()
    fireEvent.click(screen.getByRole('button', { name: /鯖1 / }))

    expect(screen.getByText(/光のコヤンスカヤ2騎/)).toHaveTextContent(text)
  })

  it('高いものが無い騎は、理由の文を出さずに内訳だけを出す', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: /鯖2 / }))

    expect(screen.queryByText(/強い理由/)).toBeNull()
    expect(screen.getAllByRole('row')).toHaveLength(8)
  })

  it('内訳の無い古いデータは、次の更新のあとに出ると書く', async () => {
    const old = Object.fromEntries([svt(1, 6)])
    delete old[1]?.attacks[0]?.parts
    io.np = { ...NP, version: 4, servants: old }
    await open()
    fireEvent.click(screen.getByRole('button', { name: /鯖1 / }))

    expect(screen.getByText('内訳は、次のデータ更新のあとに出ます。')).toBeInTheDocument()
  })

  it('バーサーカーと宝具Lv未入力の扱いは、ガチャおすすめと同じ設定を使う', async () => {
    const [, low] = svt(2, 6, undefined, { rarity: 4 })
    const [, berserker] = svt(1, 7, undefined, { className: 'berserker' })
    io.np = { ...NP, servants: { 1: berserker, 2: low } }
    localStorage.setItem(STORAGE_KEYS.LUCKY_BAG_NP_VIEW, JSON.stringify({ role: 'midOne', berserker: false }))
    own({ 1: { npLv: 1 }, 2: {} })
    await open()

    expect(ids()).toEqual(['2'])
    expect(ranking()[0]).toContain('宝具Lv未入力')
    press('宝具5とみなす')
    fireEvent.click(screen.getByRole('checkbox', { name: 'バーサーカーも含めて比べる' }))
    expect(ids()).toEqual(['1', '2'])
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.LUCKY_BAG_NP_VIEW) ?? '')).toEqual({ role: 'midOne', berserker: true, unentered: 5 })
  })

  it.each<[string, unknown, unknown, string]>([
    ['宝具のデータ', null, null, 'error'],
    ['周回クエストの敵のデータ', NP, null, 'ready'],
  ])('%sが読めないときは、そう書く', (_, np, quests, status) => {
    Object.assign(io, { np, quests, status })
    render(<StrengthRankingPage />)

    expect(screen.getByRole('alert')).toHaveTextContent('読み込めませんでした')
    expect(screen.queryByRole('list')).toBeNull()
  })
})

describe('周回の強さ: 何に使うと伸びるか', () => {
  const tab = () => press('何に使うと伸びるか')
  const cells = (id: number) => {
    const name = screen.getByRole('columnheader', { name: (text) => text.startsWith(`鯖${id} `) })
    return within(name.closest('tbody') as HTMLElement).getAllByRole('cell').map((c) => c.textContent)
  }

  it('手持ちの騎ごとに4つの件数を出し、届いている強化は「済」。母数を1回書く', async () => {
    own({ 1: { npLv: 5, lv: 100 }, 5: { npLv: 1 } })
    await open()
    tab()

    expect(cells(1)).toEqual(['済', '済', '0件', '0件'])
    expect(cells(5)).toEqual(['0件', '0件', '0件', '0件'])
    expect(screen.getByText(/件数は、全1件中。/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '最終・全体' })).toBeNull()
  })

  it('見出しで並べ替え、aria-sort を移す', async () => {
    own({ 1: { npLv: 5 }, 5: { npLv: 1 } })
    await open()
    tab()
    const order = () => screen.getAllByRole('columnheader', { name: /鯖/ }).map((h) => /鯖(\d+)/.exec(h.textContent ?? '')?.[1])
    const sorted = () => screen.getAllByRole('columnheader').filter((h) => h.getAttribute('aria-sort') === 'descending').map((h) => h.textContent)

    expect(sorted()).toEqual(['宝具+1 ▼'])
    // 1 は「済」なので後ろ
    expect(order()).toEqual(['5', '1'])
    press('Lv120')
    expect(sorted()).toEqual(['Lv120 ▼'])
    expect(order()).toEqual(['1', '5'])
  })

  it('手持ちが無ければ、表の代わりに案内と育成素材計算機へのリンク', async () => {
    await open()
    tab()

    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('所持を入れると、何に使うと伸びるかを比べられます。')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '育成素材計算機で所持を入れる' }).getAttribute('href')).toBe('/material')
  })
})
