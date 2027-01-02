import { describe, expect, it } from 'vitest'
import type { DashboardGacha } from './master-data/types'
import type { NpJudgement } from './np-top3'
import { countPickup, pickupTargets, sortPickups, splitOpenGachas, type PickupMarks } from './pickup-gacha'

const NOW = 1_800_000_000

/** 対象は `[id, rarity]` */
const gacha = (id: number, targets: [number, number][], closedAt = NOW + 100, name = 'ピックアップ召喚'): DashboardGacha => ({
  id,
  name,
  banner: '',
  openedAt: NOW - 100,
  closedAt,
  pickupServants: targets.map(([svtId, rarity]) => ({ id: svtId, name: '', rarity, face: '' })),
})

const marks = (over: Partial<PickupMarks> = {}): PickupMarks => ({
  holdings: new Map(),
  wanted: new Set(),
  skipped: new Set(),
  ...over,
})

const attack = (kind: 'up' | 'special' | 'low') => ({
  kind,
  assumed: false,
  rises: [],
  specials: [],
  best: null,
  party: null,
})

/** ID の十の位で判定を決める: 1x=up / 2x=special / 3x=low / 4x=未所持で up / 5x=宝具5とみなす */
const judge = (id: number): NpJudgement => {
  const table: NpJudgement[] = [
    { kind: 'noData' },
    attack('up'),
    attack('special'),
    attack('low'),
    { kind: 'unowned', drawn: attack('up') },
    { kind: 'max', assumedNpLv: 5 },
  ]
  return table.at(Math.floor(id / 10)) ?? { kind: 'noData' }
}

describe('splitOpenGachas', () => {
  it.each([
    ['対象が空', gacha(1, []), 0, 0],
    ['★3だけ', gacha(1, [[1, 3]]), 0, 0],
    ['★4だけ', gacha(1, [[1, 4]]), 0, 1],
    ['★5だけ', gacha(1, [[1, 5]]), 0, 1],
    ['終了済み（ちょうど）', gacha(1, [[1, 5]], NOW), 0, 0],
    ['終了の直前', gacha(1, [[1, 5]], NOW + 1), 0, 1],
    ['福袋', gacha(1, [[1, 5]], NOW + 1, '福袋召喚2027'), 1, 0],
    ['終了した福袋', gacha(1, [[1, 5]], NOW, '福袋召喚2027'), 0, 0],
  ])('%s', (_, target, bags, pickups) => {
    const result = splitOpenGachas([target], NOW * 1000)
    expect([result.bags.length, result.pickups.length]).toEqual([bags, pickups])
  })

  it('対象は★5と★4で、★5が先', () => {
    expect(pickupTargets(gacha(1, [[1, 3], [2, 4], [3, 5]])).map(s => s.id)).toEqual([3, 2])
  })
})

describe('countPickup', () => {
  const target = gacha(1, [[10, 5], [20, 5], [30, 5], [40, 4], [50, 4], [11, 3]])

  it('未所持で引くと上がる騎も数え、宝具5とみなしている騎と★3は数えない', () => {
    const hand = marks({ holdings: new Map([[10, 1], [50, null]]), wanted: new Set([20, 11]) })
    expect(countPickup(target, hand, judge)).toEqual({ total: 5, wanted: 1, up: 2, special: 1, unowned: 3, hits: 0 })
  })

  it.each([
    ['所持している騎は、上がる数と特攻の数に入れない', new Map([[10, 1], [20, 1]]), { up: 1, special: 0 }],
    ['未所持の騎に残っている印は使わない', new Map(), { up: 2, special: 1 }],
  ])('重ねなくていい印の、%s', (_, holdings, expected) => {
    expect(countPickup(target, marks({ holdings, skipped: new Set([10, 20]) }), judge)).toMatchObject({ total: 5, ...expected })
  })
})

describe('sortPickups', () => {
  const ids = (list: DashboardGacha[], over: Partial<PickupMarks> = {}, judged = true) =>
    sortPickups(list, marks(over), judged ? judge : null).map(g => g.id)

  it.each([
    ['ほしいの割合が、上がる割合より先', [gacha(1, [[10, 5]]), gacha(2, [[30, 5]])], [30], [2, 1]],
    ['上がる割合が、特攻と終了より先', [gacha(1, [[20, 5]], NOW + 1), gacha(2, [[10, 5]], NOW + 9)], [], [2, 1]],
    ['特攻の割合が、終了より先', [gacha(1, [[30, 5]], NOW + 1), gacha(2, [[20, 5]], NOW + 9)], [], [2, 1]],
    ['騎数でなく割合', [gacha(1, [[10, 5], [30, 5], [31, 5], [12, 5]]), gacha(2, [[13, 5]])], [], [2, 1]],
    ['差が無ければ終了が近い順', [gacha(1, [[30, 5]], NOW + 9), gacha(2, [[31, 5]], NOW + 1)], [], [2, 1]],
  ])('%s', (_, list, wanted, expected) => {
    expect(ids(list, { wanted: new Set(wanted) })).toEqual(expected)
  })

  it('上がる高難度クエストの1騎あたりの件数が、終了より先。「重ねなくていい」の騎は数えない', () => {
    const withHits = (id: number): NpJudgement => ({ ...judge(id), questHits: { total: 63, count: id, roles: [] } })
    const drawn = (id: number): NpJudgement => ({ kind: 'unowned', drawn: withHits(id) })
    const few = gacha(1, [[11, 5], [12, 5]], NOW + 1)
    const many = gacha(2, [[15, 5]], NOW + 9)
    expect(sortPickups([few, many], marks(), drawn).map(g => g.id)).toEqual([2, 1])
    const hand = marks({ holdings: new Map([[15, 1]]), skipped: new Set([15]) })
    expect(sortPickups([few, many], hand, withHits).map(g => g.id)).toEqual([1, 2])
  })

  it('宝具のデータが無いときは、ほしい → 未所持の割合 → 終了が近い順', () => {
    const list = [gacha(1, [[10, 5]], NOW + 1), gacha(2, [[30, 5]], NOW + 9), gacha(3, [[31, 5]], NOW + 5)]
    expect(ids(list, { holdings: new Map([[10, 1]]) }, false)).toEqual([3, 2, 1])
    expect(ids(list, { holdings: new Map([[10, 1]]), wanted: new Set([10]) }, false)).toEqual([1, 3, 2])
  })
})
