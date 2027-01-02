import { describe, expect, it } from 'vitest'
import {
  countLuckyBag,
  firstMeetRest,
  groupByClass,
  isFirstMeetBag,
  isLuckyBag,
  isQuietBag,
  luckyBagLabel,
  npRisers,
  readHoldings,
  sortLuckyBags,
  type Holdings,
  type LuckyBagSortMode,
} from './lucky-bag'
import type { ClassName } from '../interfaces/atlas-academy'
import type { NpJudgement } from './np-top3'
import type { DashboardGacha } from './master-data/types'

const svt = (id: number, className?: ClassName, rarity = 5) => ({ id, name: `鯖${id}`, rarity, face: '', className })
const bag = (id: number, ids: number[]): DashboardGacha => ({
  id,
  name: `福袋召喚2027(${id})`,
  banner: '',
  openedAt: 0,
  closedAt: 1,
  pickupServants: ids.map(i => svt(i)),
})
const NONE: ReadonlySet<number> = new Set()
const holdingsOf = (entries: [number, number | null][] = []): Holdings => new Map(entries)

describe('福袋の見分け', () => {
  it.each([
    ['福袋召喚2027(紅･全体宝具【壱】)', true, false],
    ['11周年記念福袋召喚C.A.生徒会', true, false],
    ['2027年お正月はじめまして★5未召喚福袋召喚', true, true],
    ['ニューイヤー2027 蒼崎橙子ピックアップ召喚', false, false],
    ['デスティニーオーダー召喚(七騎士)', false, false],
    ['未召喚サーヴァント応援召喚', false, false],
  ])('%s', (name, lucky, firstMeet) => {
    expect(isLuckyBag(name)).toBe(lucky)
    expect(isFirstMeetBag(name)).toBe(firstMeet)
  })

  it.each([
    ['福袋召喚2027(紅･全体宝具【壱】)', '紅･全体宝具【壱】'],
    ['11周年記念福袋召喚C.A.生徒会', '11周年記念福袋召喚C.A.生徒会'],
    ['福袋召喚2027(紅)(壱)', '福袋召喚2027(紅)(壱)'],
    ['7周年記念福袋召喚EXTRA⑥(アルターエゴ)2018.7.30～', '7周年記念福袋召喚EXTRA⑥(アルターエゴ)2018.7.30～'],
  ])('%s の表示名', (name, label) => {
    expect(luckyBagLabel(name)).toBe(label)
  })
})

describe('readHoldings', () => {
  it('所持だけを読み、宝具Lv が無ければ null にする。未所持・全体設定・壊れた項目は入れない', () => {
    const material = { all: { disabled: false }, 1: { disabled: false }, 2: { disabled: false }, 3: { disabled: true }, 4: null, 5: 'x', broken: { disabled: false } }
    expect([...readHoldings(material, { 1: { npLv: 2 }, 2: { lv: 90 }, 3: { npLv: 5 } })]).toEqual([[1, 2], [2, null]])
  })

  it('disabled が無い項目は、データ管理の所持数と同じく所持とみなす', () => {
    expect([...readHoldings({ 1: {} }, {})]).toEqual([[1, null]])
  })
})

describe('countLuckyBag', () => {
  it('所持・宝具Lv・印ごとの騎数を数える', () => {
    const holdings = holdingsOf([[2, 5], [3, 1], [4, null]])
    expect(countLuckyBag(bag(1, [1, 2, 3, 4]), holdings, new Set([1, 2, 99]))).toEqual({
      total: 4, wanted: 2, unowned: 1, stackable: 2, maxNp: 1, up: 0, hits: 0, special: 0,
    })
  })

  it('★5でない対象は数えない', () => {
    const mixed = { ...bag(1, [1]), pickupServants: [svt(1), svt(2, undefined, 4)] }
    expect(countLuckyBag(mixed, holdingsOf(), NONE).total).toBe(1)
  })
})

describe('sortLuckyBags', () => {
  const A = bag(1, [1, 2, 3])
  const B = bag(2, [4, 5, 6])
  const FOUR = bag(3, [7, 8, 9, 10])
  const EMPTY = bag(4, [])

  it.each<[string, LuckyBagSortMode, DashboardGacha[], [number, number | null][], number[], number[]]>([
    ['印が無ければ未所持の割合が高い福袋が先', 'unowned', [B, A], [[1, 1], [4, 1], [5, 1]], [], [1, 2]],
    ['未所持が多くても、印のある福袋が先', 'unowned', [A, B], [[4, 1], [5, 1], [6, 1]], [4], [2, 1]],
    ['宝具を重ねたい順でも、印のある福袋が先', 'np', [B, A], [[4, 1], [5, 1], [6, 1]], [1], [1, 2]],
    ['4騎中2騎より3騎中2騎の印が先', 'unowned', [FOUR, A], [], [7, 8, 1, 2], [1, 3]],
    ['未所持が同じなら、宝具5が少ない福袋が先', 'unowned', [A, B], [[1, 5], [4, 1]], [], [2, 1]],
    ['宝具を重ねたい順は、重ねられる騎の割合が高い福袋が先', 'np', [A, B], [[4, 1], [5, 3], [6, 5]], [], [2, 1]],
    ['宝具Lv が未入力の所持も、重ねられる騎に数える', 'np', [A, B], [[4, null]], [], [2, 1]],
    ['宝具を重ねたい順で同じなら、未所持の割合が高い福袋が先', 'np', [A, B], [[1, 5]], [], [2, 1]],
    ['すべて同じなら元の順のまま', 'unowned', [B, A], [], [], [2, 1]],
    ['対象が空の福袋は最後', 'unowned', [EMPTY, A], [[1, 5], [2, 5], [3, 5]], [], [1, 4]],
  ])('%s', (_, mode, bags, holdings, wanted, expected) => {
    expect(sortLuckyBags(bags, mode, holdingsOf(holdings), new Set(wanted)).map(b => b.id)).toEqual(expected)
  })

  it('渡した配列を並べ替えない', () => {
    const bags = [EMPTY, A]
    sortLuckyBags(bags, 'unowned', holdingsOf(), NONE)
    expect(bags).toEqual([EMPTY, A])
  })
})

describe('宝具の判定があるときの並びと折りたたみ', () => {
  const A = bag(1, [1, 2, 3])
  const B = bag(2, [4, 5, 6])

  it.each<[string, number[], number[], number[], [number, number | null][], number[]]>([
    ['top3 が上がる騎の割合が高い福袋が先', [4, 5], [1, 2, 3], [], [], [2, 1]],
    ['「ほしい」は top3 が上がる騎より先', [4, 5], [], [1], [], [1, 2]],
    ['上がる騎が同じなら、特攻の騎の割合が高い福袋が先', [1, 4], [5], [], [], [2, 1]],
    ['特攻も同じなら、未所持の割合が高い福袋が先', [], [], [], [[1, 1]], [2, 1]],
    ['重ねられる数は使わない', [], [], [], [[1, 5], [2, 5], [3, 5], [4, 1], [5, 1], [6, 1]], [1, 2]],
  ])('%s', (_, up, special, wanted, holdings, expected) => {
    const risers = { up: new Set(up), special: new Set(special), hits: new Map() }
    expect(sortLuckyBags([A, B], 'np', holdingsOf(holdings), new Set(wanted), risers).map(b => b.id)).toEqual(expected)
  })

  it.each<[string, [number, number][], number[], number[]]>([
    ['上がる高難度クエストが多い福袋が、top3 が上がる騎の割合より先', [[1, 12], [4, 2], [5, 2]], [4, 5], [1, 2]],
    ['件数は合計でなく1騎あたりで比べる', [[1, 4], [7, 5]], [], [1, 3]],
  ])('%s', (_, hits, up, expected) => {
    const risers = { up: new Set(up), special: new Set<number>(), hits: new Map(hits) }
    const other = expected.includes(3) ? bag(3, [7, 8, 9, 10]) : B
    expect(sortLuckyBags([other, A], 'np', holdingsOf(), NONE, risers).map(b => b.id)).toEqual(expected)
  })

  it('未所持が多い順は、宝具の判定を使わない', () => {
    const risers = { up: new Set([4]), special: new Set<number>(), hits: new Map([[4, 9]]) }
    expect(sortLuckyBags([A, B], 'unowned', holdingsOf(), NONE, risers).map(b => b.id)).toEqual([1, 2])
  })

  it.each<[string, number[], number[], number[], number[], boolean]>([
    ['ほしいも上がる騎もいなければ折りたたむ', [1, 2], [], [], [], true],
    ['特攻だけの福袋も折りたたむ', [1, 2], [], [1], [], true],
    ['上がる騎がいれば折りたたまない', [1, 2], [1], [], [], false],
    ['ほしいがいれば折りたたまない', [1, 2], [], [], [2], false],
    ['対象がまだ分からない福袋は折りたたまない', [], [], [], [], false],
  ])('%s', (_, ids, up, special, wanted, quiet) => {
    const count = countLuckyBag(bag(1, ids), holdingsOf(), new Set(wanted), { up: new Set(up), special: new Set(special), hits: new Map() })
    expect(isQuietBag(count)).toBe(quiet)
  })

  it('上がる高難度クエストのある騎がいれば折りたたまない', () => {
    const risers = { up: new Set<number>(), special: new Set<number>(), hits: new Map([[1, 1]]) }
    expect(isQuietBag(countLuckyBag(bag(1, [1, 2]), holdingsOf(), NONE, risers))).toBe(false)
  })

  it('「重ねなくていい」の騎は、上がる数・特攻の数・件数に入れない。未所持に戻した騎の印は使わない', () => {
    const attack = (kind: 'up' | 'special' | 'low', count: number): NpJudgement => ({
      kind, assumed: false, rises: [], specials: [], best: null, party: null, questHits: { total: 9, count, roles: [] },
    })
    const judged = new Map<number, NpJudgement>([
      [1, attack('up', 5)],
      [2, attack('up', 6)],
      [3, attack('special', 7)],
      [4, attack('special', 0)],
      [5, { kind: 'unowned', drawn: attack('up', 3) }],
    ])
    const risers = npRisers(judged.keys(), id => judged.get(id) ?? { kind: 'noData' }, new Set([2, 3, 5]))
    expect([[...risers.up], [...risers.special], [...risers.hits]]).toEqual([[1], [4], [[1, 5], [4, 0], [5, 3]]])
  })
})

describe('firstMeetRest', () => {
  it('所持しているサーヴァントの印は数えない', () => {
    const { rest, wanted } = firstMeetRest(bag(1, [1, 2, 3]), holdingsOf([[1, null]]), new Set([1, 2]))
    expect(rest.map(s => s.id)).toEqual([2, 3])
    expect(wanted).toBe(1)
  })

  it('すべて所持していれば残りは0騎', () => {
    expect(firstMeetRest(bag(1, [1]), holdingsOf([[1, 5]]), new Set([1]))).toEqual({ rest: [], wanted: 0 })
  })
})

describe('groupByClass', () => {
  it('クラスの順に分け、クラスが無い・知らないクラスのサーヴァントは最後にまとめる', () => {
    const groups = groupByClass([svt(1), svt(2, 'caster'), svt(3, 'saber'), svt(4, 'caster'), svt(5, 'newClass' as ClassName)])
    expect(groups.map(g => [g.className, g.servants.map(s => s.id)])).toEqual([['saber', [3]], ['caster', [2, 4]], [undefined, [1, 5]]])
  })
})
