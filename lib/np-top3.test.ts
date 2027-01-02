import { describe, expect, it } from 'vitest'
import {
  createNpRanking,
  DEFAULT_NP_VIEW,
  ESSENCE_ATK,
  FOU_ATK,
  readNpView,
  type NpRole,
  type NpView,
} from './np-top3'
import type { ServantLevels } from './servant-levels'
import type { ServantNp, ServantNpData } from './servant-np/types'

/** `svt` の最終の攻撃力。黒の聖杯の分が乗る */
const FINAL_ATK = 1 + ESSENCE_ATK
/** 宝具1 の倍率と、宝具2〜5 でのおよその伸び */
const rates = (base: number) => [base, base * 1.33, base * 1.46, base * 1.53, base * 1.6]
const svt = (base: number, extra: Partial<ServantNp> = {}, range: 'all' | 'one' = 'all'): ServantNp => ({
  name: `鯖${base}`,
  className: 'saber',
  rarity: 5,
  attribute: 'human',
  // フォウくんの分を足して 1 になる値
  atk: [1 - FOU_ATK],
  attacks: [{ range, power: rates(base) }],
  specials: [],
  versus: { np: [], skill: [] },
  party: { boost: 1, charge: 0, card: null },
  support: [],
  ...extra,
})

type Setup = {
  servants: Record<number, ServantNp>
  own: Record<number, number | null>
  view?: Partial<NpView>
  levels?: ServantLevels
  affinity?: ServantNpData['affinity']
  attributeAffinity?: ServantNpData['attributeAffinity']
}
const ranking = ({ servants, own, view, levels = {}, affinity = {}, attributeAffinity = {} }: Setup) =>
  createNpRanking(
    { servants, affinity, attributeAffinity, etag: null, updatedAt: '' },
    new Map(Object.entries(own).map(([id, npLv]) => [Number(id), npLv])),
    levels,
    { ...DEFAULT_NP_VIEW, ...view },
  )
const attack = (setup: Setup, id: number) => {
  const j = ranking(setup).judge(id)
  if (j.kind !== 'up' && j.kind !== 'special' && j.kind !== 'low') throw new Error(j.kind)
  return j
}
const topIds = (setup: Setup, role: NpRole = 'finalAll', enemy: 'mix' | 'rider' | 'saber' = 'mix') =>
  ranking(setup)
    .top(role, enemy)
    .map(m => m.id)

describe('重ねると top3 が上がるか', () => {
  it('4位から2位に入ると、上がる相手と順位を返す', () => {
    const setup: Setup = { servants: { 1: svt(100), 2: svt(130), 3: svt(120), 4: svt(110) }, own: { 1: 1, 2: 1, 3: 1, 4: 1 } }
    const j = attack(setup, 1)
    expect(j.kind).toBe('up')
    expect(j.rises).toHaveLength(1)
    expect(j.rises[0]).toMatchObject({ role: 'finalAll', top: 2 })
    expect(j.rises[0]?.enemies).toHaveLength(14)
    expect(ranking(setup).countRisers([1, 1, 2, 99], 'finalAll', 'mix')).toBe(1)
  })

  it.each<[string, number, 'up' | 'low']>([
    ['1%だけ上回るなら数えない', 101, 'low'],
    ['3%に届かなければ数えない', 102.9, 'low'],
    ['3%上回れば数える', 103, 'up'],
  ])('3位の騎を%s', (_, next, kind) => {
    const target = svt(0, { attacks: [{ range: 'all', power: [90, next, next, next, next] }] })
    const setup: Setup = { servants: { 1: target, 2: svt(300), 3: svt(200), 4: svt(100) }, own: { 1: 1, 2: 1, 3: 1, 4: 1 } }
    expect(attack(setup, 1).kind).toBe(kind)
  })

  it('5位どまりなら、順位と上にいる手持ちの上位3騎を返す', () => {
    const j = attack(
      { servants: { 1: svt(100), 2: svt(200), 3: svt(190), 4: svt(180), 5: svt(170) }, own: { 1: 1, 2: 3, 3: 1, 4: 1, 5: 1 } },
      1,
    )
    expect(j.kind).toBe('low')
    expect(j.best).toMatchObject({ before: 5, after: 5 })
    expect(j.best?.above.map(m => [m.id, m.npLv])).toEqual([[2, 3], [3, 1], [4, 1]])
  })

  it('もう3位以内で順位が変わらなければ、上がったと数えない', () => {
    const j = attack({ servants: { 1: svt(100), 2: svt(300) }, own: { 1: 1, 2: 1 } }, 1)
    expect(j).toMatchObject({ kind: 'low', best: { enemy: 'mix', before: 2, after: 2 } })
  })

  it('未所持・データなし・宝具5・補助', () => {
    const support = svt(0, { attacks: [], support: [{ name: 'NP獲得量', values: [20, 25, 28, 29, 30] }] })
    const r = ranking({ servants: { 1: svt(100), 2: support }, own: { 1: 5, 2: 2, 3: 1 } })
    expect(r.judge(9).kind).toBe('unowned')
    expect(r.judge(3).kind).toBe('noData')
    expect(r.judge(1).kind).toBe('max')
    expect(r.judge(2)).toEqual({ kind: 'support', effects: [{ name: 'NP獲得量', before: 25, after: 28 }] })
    expect(r.countRisers([1, 2, 3], 'finalAll', 'mix')).toBe(0)
  })
})

describe('比べる威力', () => {
  const pair = (lv: number | undefined, rarity: number) => {
    // 比べる値には、フォウくんの +1000 が入る
    const target = svt(100, { atk: [1000, 1100, 1200], rarity })
    const levels: ServantLevels = lv === undefined ? {} : { 1: { lv } }
    return ranking({ servants: { 1: target }, own: { 1: 1 }, levels }).top('finalAll', 'mix')[0]?.power
  }

  it.each<[string, number | undefined, number, number]>([
    ['★5の Lv 50 は Lv 90 の攻撃力', 50, 5, 440_000],
    ['Lv 未入力も上限の攻撃力', undefined, 5, 440_000],
    ['上限を超えていれば今の Lv', 91, 5, 450_000],
    ['★4の上限は Lv 80', 81, 4, 450_000],
    ['表の外の Lv は最後の値', 120, 5, 460_000],
  ])('%s', (_, lv, rarity, power) => {
    expect(pair(lv, rarity)).toBeCloseTo(power)
  })

  it('フォウくんの値が +1000 を超えていればその値で、届いていないか入っていなければ +1000 で比べる', () => {
    const servants = { 1: svt(100, { atk: [1000] }) }
    const power = (levels: ServantLevels) => ranking({ servants, own: { 1: 1 }, levels }).top('finalAll', 'mix')[0]?.power
    expect(power({ 1: { fouAtk: 2000 } })).toBeCloseTo(540_000)
    expect(power({ 1: { fouAtk: 1000 } })).toBeCloseTo(440_000)
    expect(power({ 1: { fouAtk: 500 } })).toBeCloseTo(440_000)
    expect(power({ 1: { fouAtk: 0 } })).toBeCloseTo(440_000)
    expect(power({ 1: { lv: 90 } })).toBeCloseTo(440_000)
  })

  it('未所持の騎に残ったフォウくんの値は使わない', () => {
    const servants = { 1: svt(100, { atk: [1000] }), 2: svt(100, { atk: [1100] }), 3: svt(100, { atk: [1100] }), 4: svt(100, { atk: [1100] }) }
    const r = ranking({ servants, own: { 2: 1, 3: 1, 4: 1 }, levels: { 1: { fouAtk: 3000 } } })
    expect(r.judge(1)).toMatchObject({ kind: 'unowned', drawn: { kind: 'low' } })
  })

  it('混成は七騎士への相性の平均で比べる（八騎士目より後は入れない）', () => {
    const affinity = { saber: { saber: 1, archer: 0.5, lancer: 2, rider: 1, caster: 1, assassin: 1, berserker: 1.5, ruler: 100 } } as unknown as ServantNpData['affinity']
    const power = ranking({ servants: { 1: svt(100) }, own: { 1: 1 }, affinity }).top('finalAll', 'mix')[0]?.power
    expect(power).toBeCloseTo((100 * FINAL_ATK * 8) / 7)
  })

  it('役割は宝具の範囲で分ける', () => {
    const setup: Setup = { servants: { 1: svt(100), 2: svt(100, {}, 'one') }, own: { 1: 1, 2: 1 } }
    expect(topIds(setup, 'finalAll')).toEqual([1])
    expect(topIds(setup, 'finalOne')).toEqual([2])
    expect(topIds(setup, 'midAll')).toEqual([])
    expect(topIds(setup, 'midOne')).toEqual([])
  })

  it.each([
    [1.2, 0, true],
    [1.19, 0, false],
    [1, 20, true],
    [1, 19, false],
  ])('道中: 味方の宝具 %s 倍・NP %s', (boost, charge, expected) => {
    const party = { boost, charge, card: null }
    const setup: Setup = { servants: { 1: svt(100, { party }), 2: svt(100, { party }, 'one') }, own: { 1: 1, 2: 1 } }
    expect(topIds(setup, 'midAll')).toEqual(expected ? [1] : [])
    expect(topIds(setup, 'midOne')).toEqual(expected ? [2] : [])
  })

  it('味方への効果は、選んだ役割が道中で、その範囲の宝具を持つときだけ添える', () => {
    const party = { boost: 1.3, charge: 0, card: null }
    const shown = (role: NpView['role']) =>
      attack({ servants: { 1: svt(100, { party }, 'one') }, own: { 1: 1 }, view: { role } }, 1).party
    expect(shown('every')).toEqual(party)
    expect(shown('midOne')).toEqual(party)
    expect(shown('midAll')).toBeNull()
    expect(shown('finalOne')).toBeNull()
  })

  it('バーサーカーを比べないと、順位からも判定からも抜ける', () => {
    const setup: Setup = {
      servants: { 1: svt(100), 2: svt(300, { className: 'berserker' }) },
      own: { 1: 1, 2: 1 },
      view: { berserker: false },
    }
    expect(topIds(setup)).toEqual([1])
    expect(ranking(setup).judge(2).kind).toBe('excluded')
    expect(ranking(setup).countRisers([2], 'finalAll', 'mix')).toBe(0)
    expect(topIds({ ...setup, view: { berserker: true } })).toEqual([2, 1])
  })

  it('宝具Lv が未入力の★4以下だけ、選んだ値とみなす。★5はいつでも宝具1', () => {
    const setup: Setup = { servants: { 1: svt(100, { rarity: 4 }), 2: svt(100) }, own: { 1: null, 2: null } }
    for (const [unentered, npLv] of [[1, 1], [5, 5]] as const) {
      const r = ranking({ ...setup, view: { unentered } })
      const members = new Map(r.top('finalAll', 'mix').map(m => [m.id, m]))
      expect(members.get(1)).toMatchObject({ npLv, assumed: true })
      expect(members.get(2)).toMatchObject({ npLv: 1, assumed: true })
    }
    expect(ranking({ ...setup, view: { unentered: 5 } }).judge(1)).toEqual({ kind: 'max', assumedNpLv: 5 })
    expect(ranking(setup).judge(2)).toMatchObject({ assumedNpLv: 1 })
    expect(ranking({ ...setup, own: { 1: 2 } }).judge(1)).not.toHaveProperty('assumedNpLv')
  })
})

describe('道中と最終', () => {
  const party = { boost: 1.3, charge: 0, card: null }
  /** 1 は自分の宝具威力の強化が大きく、礼装の宝具威力が足し算で薄まる。2 は攻撃力かカードの強化が大きい */
  const setup: Setup = {
    servants: {
      1: svt(0, { party, attacks: [{ range: 'all', power: rates(200), finalPower: rates(280) }] }),
      2: svt(0, { party, attacks: [{ range: 'all', power: rates(170), finalPower: rates(306) }] }),
    },
    own: { 1: 1, 2: 1 },
  }

  it('礼装の宝具威力で、道中と最終の順位が入れ替わる', () => {
    expect(topIds(setup, 'midAll')).toEqual([1, 2])
    expect(topIds(setup, 'finalAll')).toEqual([2, 1])
  })

  it('最終だけ、黒の聖杯の攻撃力を足す', () => {
    const power = (role: NpRole) => ranking(setup).top(role, 'mix').map(m => m.power)
    expect(power('midAll')).toEqual([200, 170])
    expect(power('finalAll')).toEqual([306 * FINAL_ATK, 280 * FINAL_ATK])
  })

  it.each<['rider' | undefined]>([['rider'], [undefined]])('最終の特攻は finalRates、道中は rates（%s）', enemyClass => {
    const specials = [{ target: 'x', rates: [1, 2, 2, 2, 2], finalRates: [1, 1, 1, 1, 1], enemyClass }]
    const r = ranking({ servants: { 1: svt(100, { party, specials }), 2: svt(140, { party }) }, own: { 1: 1, 2: 1 } })
    // 重ねると rates が 2 になる。クラスへの特攻はライダーの相手で、ほかの特攻は補足で数える
    const j = r.judge(1)
    if (j.kind !== 'up' && j.kind !== 'special') throw new Error(j.kind)
    const hit = enemyClass ? j.rises : j.specials
    expect(hit.map(h => h.role)).toEqual(['midAll'])
  })

  it('最終の値が無い版3のデータは、今ある値で比べる', () => {
    const specials = [{ target: 'rider', rates: [2, 2, 2, 2, 2], enemyClass: 'rider' as const }]
    const old: Setup = { servants: { 1: svt(100, { party, specials }), 2: svt(250, { party }) }, own: { 1: 1, 2: 1 } }
    expect(ranking(old).top('finalAll', 'rider').map(m => m.power)).toEqual([250 * FINAL_ATK, 200 * FINAL_ATK])
    expect(ranking(old).top('midAll', 'rider').map(m => m.power)).toEqual([250, 200])
    expect(attack(old, 1).rises.map(r => r.role)).toEqual(['finalAll', 'midAll'])
  })
})

describe('特攻', () => {
  /** 1 はふつうだと4位のまま、特攻が乗れば上がる */
  const withSpecial = (enemyClass?: 'rider'): Setup => ({
    servants: {
      1: svt(100, { specials: [{ target: '特攻相手', rates: [2, 2, 2, 2, 2], enemyClass }] }),
      2: svt(300),
      3: svt(250),
      4: svt(210),
    },
    own: { 1: 1, 2: 1, 3: 1, 4: 1 },
  })

  it('特攻の相手にだけ上がる騎は、別に返して top3 の騎数に入れない', () => {
    const j = attack(withSpecial(), 1)
    expect(j.kind).toBe('special')
    expect(j.rises).toEqual([])
    expect(j.specials).toEqual([{ role: 'finalAll', target: '特攻相手', top: 2 }])
    expect(topIds(withSpecial(), 'finalAll', 'rider')).toEqual([2, 3, 4])
  })

  it('クラスへの特攻は、そのクラスの相手では効き、ほかのクラスの相手では効かない', () => {
    // 200 で 4位（210 の下）。重ねて 266 なら 2位
    expect(ranking(withSpecial('rider')).top('finalAll', 'rider')).toHaveLength(3)
    expect(topIds({ ...withSpecial('rider'), own: { 1: 2, 2: 1 } }, 'finalAll', 'rider')).toEqual([2, 1])
    expect(ranking({ ...withSpecial('rider'), own: { 1: 2 } }).top('finalAll', 'rider')[0]?.power).toBeCloseTo(266 * FINAL_ATK)
    expect(ranking({ ...withSpecial('rider'), own: { 1: 2 } }).top('finalAll', 'saber')[0]?.power).toBeCloseTo(133 * FINAL_ATK)
  })

  it('クラスへの特攻は、混成では七騎士の平均に入る', () => {
    const power = ranking({ ...withSpecial('rider'), own: { 1: 1 } }).top('finalAll', 'mix')[0]?.power
    expect(power).toBeCloseTo((100 * FINAL_ATK * 8) / 7)
  })

  it('クラスへの特攻は、上がる相手として数え、特攻の補足には出さない', () => {
    const j = attack(withSpecial('rider'), 1)
    expect(j.kind).toBe('up')
    expect(j.rises[0]?.enemies).toEqual(['rider'])
    expect(j.specials).toEqual([])
  })
})

describe('相手の天地人', () => {
  const attributeAffinity = { human: { sky: 1.1, earth: 0.9 }, sky: { earth: 1.1, human: 0.9 } }
  /** 1（人）は 2（天）より威力が 5% 高い。地の相手では、相性で 2 が上になる */
  const party = { boost: 1.3, charge: 0, card: null }
  const setup: Setup = {
    servants: {
      1: svt(105, { party }),
      2: svt(100, { party, attribute: 'sky' }),
      3: svt(300, { party }),
      4: svt(200, { party }),
    },
    own: { 1: 1, 2: 1, 3: 1, 4: 1 },
    attributeAffinity,
  }
  const pair: Setup = { ...setup, own: { 1: 1, 2: 1 } }

  it('最終は相性で順位が入れ替わり、同じ役割・クラスでも前の順位表を使い回さない', () => {
    const r = ranking(pair)
    const ids = (attribute?: 'sky' | 'earth') => r.top('finalAll', 'mix', attribute).map(m => m.id)
    expect(ids()).toEqual([1, 2])
    expect(ids('earth')).toEqual([2, 1])
    expect(ids('sky')).toEqual([1, 2])
    expect(ids()).toEqual([1, 2])
    expect(r.top('finalAll', 'mix', 'earth')[0]?.power).toBeCloseTo(110 * FINAL_ATK)
  })

  it('指定なしは相性の表があっても掛けない', () => {
    expect(ranking(pair).top('finalAll', 'mix').map(m => m.power)).toEqual([105 * FINAL_ATK, 100 * FINAL_ATK])
  })

  it('上がる騎数にも効き、カードの判定は変わらない', () => {
    // 2 は指定なしなら 4位から 3位に上がる。地の相手ではもう 3位なので、重ねても順位が変わらない
    const r = ranking(setup)
    const judged = r.judge(2)
    expect(r.countRisers([2], 'finalAll', 'mix')).toBe(1)
    expect(r.countRisers([2], 'finalAll', 'mix', false, 'earth')).toBe(0)
    expect(r.judge(2)).toEqual(judged)
  })

  it('道中は天地人を選んでも、順位も威力も騎数も変わらない', () => {
    const r = ranking(setup)
    for (const attribute of ['sky', 'earth', 'human'] as const) {
      expect(r.top('midAll', 'mix', attribute)).toEqual(r.top('midAll', 'mix'))
      expect(r.countRisers([1, 2], 'midAll', 'mix', false, attribute)).toBe(r.countRisers([1, 2], 'midAll', 'mix'))
    }
  })

  it('相性の表が無い古いデータは、どの組も 1 とする', () => {
    const old = createNpRanking(
      { servants: pair.servants, affinity: {}, etag: null, updatedAt: '' } as unknown as ServantNpData,
      new Map([[1, 1], [2, 1]]),
      {},
      DEFAULT_NP_VIEW,
      [],
    )
    expect(old.top('finalAll', 'mix', 'earth').map(m => m.power)).toEqual([105 * FINAL_ATK, 100 * FINAL_ATK])
  })
})

describe('相手の天地人への特攻', () => {
  const party = { boost: 1.3, charge: 0, card: null }
  /** 1（100）は、人への特攻が乗る最終だけ 2（120）を超える */
  const pair = (versus: ServantNp['versus']): Setup => ({
    servants: { 1: svt(100, { party, versus }), 2: svt(120, { party }) },
    own: { 1: 1, 2: 1 },
  })
  const ids = (setup: Setup, role: NpRole, attribute?: 'human' | 'sky') =>
    ranking(setup).top(role, 'mix', attribute).map(m => m.id)

  it.each<[string, ServantNp['versus']]>([
    ['スキル（最終は finalAdd）', { np: [], skill: [{ anyOf: ['202', '1001'], add: 0, finalAdd: 0.5 }] }],
    ['版3のスキル（add）', { np: [], skill: [{ anyOf: ['202'], add: 0.5 }] }],
    ['宝具', { np: [{ trait: '202', rates: [1.5, 1.5, 1.5, 1.5, 1.5] }], skill: [] }],
  ])('%sの特攻は、その天地人を選んだ最終の順位にだけ効く', (_, versus) => {
    const setup = pair(versus)
    expect(ids(setup, 'finalAll')).toEqual([2, 1])
    expect(ids(setup, 'finalAll', 'human')).toEqual([1, 2])
    expect(ids(setup, 'finalAll', 'sky')).toEqual([2, 1])
    expect(ids(setup, 'midAll', 'human')).toEqual([2, 1])
  })

  it('スキルの特攻は足し、宝具の特攻は掛ける', () => {
    const special = { anyOf: ['202'], add: 0.5 }
    const versus = { np: [{ trait: '202', rates: [1.5] }], skill: [special, special] }
    expect(ranking(pair(versus)).top('finalAll', 'mix', 'human')[0]?.power).toBeCloseTo(300 * FINAL_ATK)
  })

  it('クラスへのスキルの特攻と天地人への特攻は、掛け合わせずに足す', () => {
    const versus = { np: [], skill: [{ anyOf: ['100'], add: 0.25 }, { anyOf: ['202'], add: 0.5 }] }
    const specials = [{ target: 'セイバー', enemyClass: 'saber' as const, rates: [1.25] }]
    const setup = { servants: { 1: svt(100, { versus, specials }) }, own: { 1: 1 } }
    const power = (enemy: 'saber' | 'caster', attribute?: 'human') => ranking(setup).top('finalAll', enemy, attribute)[0]?.power
    expect(power('saber')).toBeCloseTo(125 * FINAL_ATK)
    expect(power('saber', 'human')).toBeCloseTo(175 * FINAL_ATK)
    expect(power('caster', 'human')).toBeCloseTo(150 * FINAL_ATK)
  })

  it('別の特性も要る特攻と、除く特攻は入れない', () => {
    const setup = pair({ np: [{ trait: '!202', rates: [2] }], skill: [{ anyOf: ['202&300'], add: 1 }] })
    expect(ids(setup, 'finalAll', 'human')).toEqual([2, 1])
  })

  it('versus の無い古いデータでも比べられる', () => {
    const setup = pair(undefined as unknown as ServantNp['versus'])
    expect(ids(setup, 'finalAll', 'human')).toEqual([2, 1])
  })
})

describe('readNpView', () => {
  it.each([null, undefined, 'x', 1, [], {}, { role: 'boss', berserker: 'no', unentered: 3 }])('壊れた保存値 %j は既定にする', stored => {
    expect(readNpView(stored)).toEqual(DEFAULT_NP_VIEW)
  })

  it('読める欄は残す', () => {
    expect(readNpView({ role: 'midOne', berserker: false, unentered: 5 })).toEqual({ role: 'midOne', berserker: false, unentered: 5 })
  })

  it('分ける前の道中担当は、道中・全体に引き継ぐ', () => {
    expect(readNpView({ role: 'mid', berserker: false, unentered: 5 })).toEqual({ role: 'midAll', berserker: false, unentered: 5 })
  })
})
