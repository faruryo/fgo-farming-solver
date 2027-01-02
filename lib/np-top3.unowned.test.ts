import { describe, expect, it } from 'vitest'
import { createNpRanking, DEFAULT_NP_VIEW, FOU_ATK, type NpJudgement, type NpView } from './np-top3'
import type { ServantNp, ServantNpData } from './servant-np/types'
import type { Holdings } from './lucky-bag'
import type { ServantLevels } from './servant-levels'

const svt = (atk: number, over: Partial<ServantNp> = {}): ServantNp => ({
  name: `atk${atk}`,
  className: 'saber',
  rarity: 5,
  attribute: 'human',
  // フォウくんの分を足した値が atk になる
  atk: [atk - FOU_ATK, atk * 2 - FOU_ATK],
  attacks: [{ range: 'all', power: [1, 2, 3, 4, 5] }],
  specials: [],
  versus: { np: [], skill: [] },
  party: { boost: 1, charge: 0, card: null },
  support: [],
  ...over,
})

// 1〜3 は手持ち、10 以降は未所持の対象
const data: ServantNpData = {
  servants: {
    1: svt(3000),
    2: svt(2000),
    3: svt(1000),
    10: svt(2500),
    11: svt(900),
    12: svt(9999, { attacks: [], support: [{ name: 'NP', values: [20, 30, 40, 45, 50] }] }),
    13: svt(9999, { className: 'berserker' }),
    14: svt(5000, { rarity: 4 }),
    15: svt(900, { specials: [{ target: 'セイバー', enemyClass: 'saber', rates: [1.5, 2, 2.5, 3, 3.5] }] }),
  },
  affinity: {},
  attributeAffinity: {},
  etag: null,
  updatedAt: '',
}
const HAND: Holdings = new Map([[1, 1], [2, 1], [3, 1]])

const judge = (id: number, holdings: Holdings = HAND, view: Partial<NpView> = {}, levels: ServantLevels = {}) =>
  createNpRanking(data, holdings, levels, { ...DEFAULT_NP_VIEW, role: 'finalAll', ...view }).judge(id)

const drawn = (j: NpJudgement) => (j.kind === 'unowned' ? j.drawn : undefined)

describe('未所持の騎を引いたときの判定', () => {
  it('宝具1で手持ちの3位以内に入れば up。比べる相手に自分は入れない', () => {
    expect(drawn(judge(10))).toMatchObject({
      kind: 'up',
      assumed: false,
      rises: [{ role: 'finalAll', top: 2 }],
      best: { before: Infinity, after: 2, above: [{ id: 1 }] },
    })
  })

  it('宝具1で4位より下なら low と、上にいる手持ち', () => {
    expect(drawn(judge(11))).toMatchObject({
      kind: 'low',
      rises: [],
      best: { after: 4, above: [{ id: 1 }, { id: 2 }, { id: 3 }] },
    })
  })

  it('3%の差に届かなければ、その手持ちより上に数えない', () => {
    const near = { ...data, servants: { ...data.servants, 10: svt(1020) } }
    const ranking = createNpRanking(near, HAND, {}, { ...DEFAULT_NP_VIEW, role: 'finalAll' })
    expect(drawn(ranking.judge(10))).toMatchObject({ kind: 'low', best: { after: 4 } })
  })

  it('クラスへの特攻は、宝具1の倍率でふつうの威力に入れる', () => {
    expect(drawn(judge(15))).toMatchObject({
      kind: 'up',
      rises: [{ role: 'finalAll', enemies: ['mix', 'saber'], top: 2 }],
      specials: [],
    })
  })

  it('残っている Lv の値は使わず、上限 Lv で比べる', () => {
    expect(drawn(judge(11, HAND, {}, { 11: { lv: 120 } }))).toMatchObject({ kind: 'low' })
  })

  it('補助宝具は宝具1の値だけ', () => {
    expect(drawn(judge(12))).toEqual({ kind: 'support', effects: [{ name: 'NP', before: 20, after: 20 }] })
  })

  it('バーサーカーを比べないときは判定しない', () => {
    expect(drawn(judge(13, HAND, { berserker: false }))).toEqual({ kind: 'excluded' })
    expect(drawn(judge(13))).toMatchObject({ kind: 'up' })
  })

  it('手持ちが空なら1位', () => {
    expect(drawn(judge(11, new Map()))).toMatchObject({ kind: 'up', rises: [{ top: 1 }] })
  })

  it('同じ騎の判定は作り直さない', () => {
    const ranking = createNpRanking(data, HAND, {}, DEFAULT_NP_VIEW)
    expect(ranking.judge(10)).toBe(ranking.judge(10))
    expect(ranking.judge(1)).toBe(ranking.judge(1))
  })

  it('宝具のデータが無ければ noData', () => {
    expect(judge(99)).toEqual({ kind: 'unowned', drawn: { kind: 'noData' } })
  })

  it('引く前の騎は、手持ちの top3 にも上がる騎数にも入れない', () => {
    const ranking = createNpRanking(data, HAND, {}, DEFAULT_NP_VIEW)
    ranking.judge(10)
    expect(ranking.top('finalAll', 'mix').map(m => m.id)).toEqual([1, 2, 3])
    expect(ranking.countRisers([10], 'finalAll', 'mix')).toBe(0)
  })
})

describe('上がる騎数', () => {
  const count = (id: number, drawn?: boolean, view: Partial<NpView> = {}) =>
    createNpRanking(data, HAND, {}, { ...DEFAULT_NP_VIEW, ...view }).countRisers([id], 'finalAll', 'mix', drawn)

  it('未所持は、drawn を指定したときだけ、引いて入る分を数える', () => {
    expect([count(10), count(10, true)]).toEqual([0, 1])
    expect(count(11, true)).toBe(0)
    expect(count(99, true)).toBe(0)
    expect(count(13, true, { berserker: false })).toBe(0)
  })

  it('所持している騎の数え方は drawn で変わらない', () => {
    expect([count(2), count(2, true)]).toEqual([1, 1])
    expect([count(1), count(1, true)]).toEqual([0, 0])
  })
})

describe('宝具5とみなしている騎', () => {
  const hand: Holdings = new Map([[14, null], [1, 5]])

  it('未入力を宝具5とみなすときだけ assumedNpLv を付ける', () => {
    expect(judge(14, hand, { unentered: 5 })).toEqual({ kind: 'max', assumedNpLv: 5 })
    expect(judge(1, hand, { unentered: 5 })).toEqual({ kind: 'max' })
  })
})
