import { describe, expect, it } from 'vitest'
import { compareUpgrades, everyMember, ownMembers, rankStrength, sortByUpgrade, type Upgrade } from './np-strength'
import { DEFAULT_NP_VIEW, ESSENCE_ATK, FOU_ATK, type NpView } from './np-top3'
import type { ServantLevels } from './servant-levels'
import type { WaveEnemy, WaveQuest } from './quest-waves/types'
import type { NpParts, ServantNp, ServantNpData } from './servant-np/types'

const parts = (np: number, extra: Partial<NpParts> = {}): NpParts => ({
  card: 'buster',
  np: [np, np * 1.2, np * 1.3, np * 1.4, np * 1.5],
  cardRate: 1,
  classRate: 1,
  attack: { self: 0, ally: 0 },
  cardPower: { self: 0, ally: 0 },
  npPower: { self: 0, essence: 0 },
  ...extra,
})
const svt = (power: number, extra: Partial<ServantNp> = {}, over: Partial<NpParts> = {}): ServantNp => {
  const p = parts(power, over)
  const product = (essence: number) => p.np.map(np =>
    np * p.cardRate * p.classRate * (1 + p.attack.self + p.attack.ally) *
    (1 + p.cardPower.self + p.cardPower.ally) * (1 + p.npPower.self + essence))
  return {
    name: `鯖${power}`,
    className: 'saber',
    rarity: 5,
    attribute: 'human',
    // フォウくんの分を足して 1 になる値
    atk: [1 - FOU_ATK],
    attacks: [{ range: 'all', power: product(0), finalPower: product(p.npPower.essence), parts: p }],
    specials: [],
    versus: { np: [], skill: [] },
    party: { boost: 1.5, charge: 0, card: null },
    support: [],
    ...extra,
  }
}
const data = (servants: Record<number, ServantNp>, extra: Partial<ServantNpData> = {}): ServantNpData =>
  ({ servants, affinity: {}, attributeAffinity: {}, etag: null, updatedAt: '', ...extra })
const enemy = (extra: Partial<WaveEnemy> = {}): WaveEnemy => ({ hp: 100, className: 'rider', attribute: 'human', traits: [], ...extra })
const quest = (id: number, ...waves: WaveEnemy[][]): WaveQuest => ({ id, name: '', group: '', waves })
const pair = (className = 'rider'): WaveEnemy[] => [enemy({ className }), enemy({ className })]

const view = (extra: Partial<NpView> = {}): NpView => ({ ...DEFAULT_NP_VIEW, ...extra })
const rankAll = (servants: Record<number, ServantNp>, quests: WaveQuest[], extra: Partial<ServantNpData> = {}, npLv: 1 | 5 = 1) => {
  const source = data(servants, extra)
  return rankStrength(source, quests, everyMember(source, npLv, view()), 'finalAll')
}

describe('役割ごとのランキング', () => {
  it('周回クエストの敵の大半に2倍の騎が、どのクラスにも1.5倍の騎より上', () => {
    const affinity = {
      berserker: { saber: 1.5, rider: 1.5, lancer: 1.5 },
      archer: { saber: 2, rider: 1, lancer: 1 },
    } as unknown as ServantNpData['affinity']
    const quests = [
      quest(1, pair('saber')), quest(2, pair('rider'), pair('saber')),
      quest(3, pair('lancer'), pair('saber')), quest(4, pair('lancer')),
    ]
    const { rows, questTotal } = rankAll(
      { 1: svt(100, { className: 'berserker' }), 2: svt(100, { className: 'archer' }) },
      quests,
      { affinity },
    )

    expect(rows.map(r => r.member.id)).toEqual([2, 1])
    // ウェーブの平均は (2+2+2+1)/4 = 1.75 と 1.5
    expect(rows.map(r => r.score)).toEqual([100, 86])
    expect(questTotal).toBe(4)
  })

  it('上位3騎に入るクエストの件数を、その役割で数えたクエストの件数と出す', () => {
    const servants = { 1: svt(400), 2: svt(300), 3: svt(200), 4: svt(100) }
    // 敵が1体だけのウェーブは全体の役割では数えない
    const { rows, questTotal } = rankAll(servants, [quest(1, pair()), quest(2, [enemy()])])

    expect(questTotal).toBe(1)
    expect(rows.map(r => [r.member.id, r.hits])).toEqual([[1, 1], [2, 1], [3, 1], [4, 0]])
  })

  it('全員は、手持ちの Lv・フォウくんを使わず、選んだ宝具Lv で比べる', () => {
    const grown = svt(100, { atk: Array.from({ length: 31 }, (_, i) => (i === 30 ? 2000 : 1000)) })
    const source = data({ 1: grown })
    const levels: ServantLevels = { 1: { lv: 120, fouAtk: 3000 } }
    const powerOf = (members: ReturnType<typeof ownMembers>) =>
      rankStrength(source, [quest(1, pair())], members, 'finalAll').rows[0]?.breakdown?.atk

    expect(powerOf(ownMembers(source, new Map([[1, 5]]), levels, view()))).toMatchObject({ total: 2000 + 3000 + ESSENCE_ATK, lv: 120, fou: 3000 })
    const all = everyMember(source, 1, view())
    expect(all.map(m => m.npLv)).toEqual([1])
    expect(powerOf(all)).toEqual({ total: 2000 + ESSENCE_ATK, lv: 90, base: 1000, fou: FOU_ATK, essence: ESSENCE_ATK })
    expect(everyMember(source, 5, view()).map(m => m.npLv)).toEqual([5])
  })

  it('バーサーカーを比べない設定と、その役割の宝具が無い騎は入れない', () => {
    const source = data({
      1: svt(100, { className: 'berserker' }),
      2: svt(100, { attacks: [] }),
      3: svt(100),
    })
    const { rows } = rankStrength(source, [quest(1, pair())], everyMember(source, 1, view({ berserker: false })), 'finalAll')

    expect(rows.map(r => r.member.id)).toEqual([3])
  })

  it('その役割で戦うウェーブが無ければ、並べない', () => {
    expect(rankAll({ 1: svt(100) }, [quest(1, [enemy()])])).toEqual({ questTotal: 0, rows: [] })
  })
})

describe('強さの理由', () => {
  const plain = { cardPower: { self: 0, ally: 1 } }
  const strong = { cardPower: { self: 0.2, ally: 1.3 } }
  const rowOf = (over: Partial<NpParts>, base: Partial<NpParts> = plain) =>
    rankAll({ 1: svt(100, {}, over), 2: svt(100, {}, base), 3: svt(100, {}, base) }, [quest(1, pair())])
      .rows.find(r => r.member.id === 1)?.breakdown

  it('中央値より1割以上高い値を、理由にする', () => {
    const b = rowOf(strong)

    expect(b?.factors.map(f => f.key)).toEqual(['np', 'atk', 'classRate', 'attack', 'cardPower', 'npPower', 'enemy'])
    expect(b?.factors.find(f => f.key === 'cardPower')).toMatchObject({ value: 2.5, ratio: 1.25 })
    expect(b?.reasons.map(f => f.key)).toEqual(['cardPower'])
    expect(b?.parts.cardPower).toEqual({ self: 0.2, ally: 1.3 })
  })

  it.each<[string, number, string[]]>([
    ['ちょうど1割高い値は理由にする', 110, ['np']],
    ['1割に届かなければ理由にしない', 109, []],
  ])('%s', (_, np, keys) => {
    const b = rankAll({ 1: svt(np), 2: svt(100), 3: svt(100) }, [quest(1, pair())]).rows[0]?.breakdown

    expect(b?.reasons.map(f => f.key)).toEqual(keys)
  })

  it('宝具が2つ以上ある騎は、その役割で使う宝具の内訳を出す', () => {
    const attack = (range: 'all' | 'one', power: number, finalPower: number, card: NpParts['card']) =>
      ({ range, power: Array(5).fill(power), finalPower: Array(5).fill(finalPower), parts: parts(1, { card }) })
    const source = data({
      // 全体は、道中なら arts、最終なら buster のほうが高い
      1: svt(1, { attacks: [attack('one', 9, 9, 'quick'), attack('all', 3, 4, 'arts'), attack('all', 2, 5, 'buster')] }),
      2: svt(1),
    })
    const of = (role: 'finalAll' | 'finalOne' | 'midAll') =>
      rankStrength(source, [quest(1, pair(), pair()), quest(2, [enemy()])], everyMember(source, 1, view()), role)
        .rows.find(r => r.member.id === 1)?.breakdown

    expect(of('finalOne')?.parts.card).toBe('quick')
    expect(of('midAll')?.parts.card).toBe('arts')
    expect(of('finalAll')?.parts.card).toBe('buster')
  })

  it('味方の特攻を入れているのは、攻撃宝具がすべて Buster の騎だけ', () => {
    const [buster] = svt(1).attacks
    const [arts] = svt(1, {}, { card: 'arts' }).attacks
    const rows = rankAll({ 1: svt(3), 2: svt(2, { attacks: [buster, arts].flatMap(a => a ?? []) }) }, [quest(1, pair())]).rows

    expect(rows.map(r => r.breakdown?.allySpecial)).toEqual([true, false])
  })

  it('理由は高い順に2つまで', () => {
    const b = rowOf({ ...strong, classRate: 1.5, attack: { self: 0.4, ally: 0 } })

    expect(b?.reasons.map(f => f.key)).toEqual(['classRate', 'attack'])
  })

  it('7つを掛けた値は、威力の平均と一致する', () => {
    const over: Partial<NpParts> = {
      cardRate: 0.8, classRate: 1.1, attack: { self: 0.2, ally: 0.4 }, cardPower: { self: 0.2, ally: 1.3 },
      npPower: { self: 0.2, essence: 0.8 },
    }
    const servants = { 1: svt(6, { atk: [9000], versus: { np: [{ trait: '2002', rates: [1.5] }], skill: [] } }, over) }
    const quests = [quest(1, [enemy({ hp: 30, traits: [2002] }), enemy({ hp: 70 })])]
    const row = rankAll(servants, quests).rows[0]
    const product = row?.breakdown?.factors.reduce((sum, f) => sum * f.value, 1)

    expect(row?.breakdown?.factors.find(f => f.key === 'enemy')?.value).toBeCloseTo(1.15)
    expect(product).toBeCloseTo((9000 + FOU_ATK + ESSENCE_ATK) * 6 * 0.8 * 1.1 * 1.6 * 2.5 * 2 * 1.15)
  })

  it('道中は礼装の分を足さない', () => {
    const source = data({ 1: svt(100, {}, { npPower: { self: 0.2, essence: 0.8 } }) })
    const { rows } = rankStrength(source, [quest(1, pair(), pair())], everyMember(source, 1, view()), 'midAll')

    expect(rows[0]?.breakdown?.atk).toMatchObject({ total: 1, essence: 0 })
    expect(rows[0]?.breakdown?.factors.find(f => f.key === 'npPower')?.value).toBeCloseTo(1.2)
  })

  it('内訳の無い古いデータは、並べて内訳だけ持たない', () => {
    const old = svt(100)
    delete old.attacks[0]?.parts
    const row = rankAll({ 1: old }, [quest(1, pair())]).rows[0]

    expect(row?.score).toBe(100)
    expect(row?.breakdown).toBeNull()
  })
})

describe('強化の比較', () => {
  /** 2〜4 の宝具1は 300・200・150。1 は 100 */
  const rivals = { 2: svt(300), 3: svt(200), 4: svt(150) }
  const compare = (target: ServantNp, level: ServantLevels[string] = {}, npLv = 1, extra: Partial<NpView> = {}) => {
    const holdings = new Map([[1, npLv], [2, 1], [3, 1], [4, 1]])
    return compareUpgrades(data({ 1: target, ...rivals }), [quest(1, pair())], holdings, { 1: level }, view(extra))
  }
  const countsOf = (result: ReturnType<typeof compare>) =>
    Object.fromEntries(result.rows.find(r => r.member.id === 1)?.counts ?? [])

  it.each<[Upgrade, ServantNp, number]>([
    ['np', svt(130), 1],
    ['lv100', svt(130, { atk: [...Array.from({ length: 10 }, () => 1 - FOU_ATK), 2000] }), 1],
    ['lv100', svt(130), 0],
  ])('%s だけを行ったときの件数', (upgrade, target, count) => {
    expect(new Map(Object.entries(countsOf(compare(target)))).get(upgrade)).toBe(count)
  })

  it('聖杯は Lv100 と Lv120、フォウくんは +2000 の攻撃力で数える', () => {
    // 上限 Lv90 から +10 と +30 の攻撃力。最終は黒の聖杯の分も足して比べる
    const atk = Array.from({ length: 31 }, (_, i) => 1 - FOU_ATK + (i >= 30 ? 2000 : 0))
    const result = compare(svt(130, { atk }))

    expect(countsOf(result)).toEqual({ np: 1, lv100: 0, lv120: 1, fou: 1 })
    expect(result.questTotal).toBe(1)
  })

  it('届いている強化は null', () => {
    expect(countsOf(compare(svt(130), { lv: 100 }, 5))).toMatchObject({ np: null, lv100: null, lv120: 0, fou: 1 })
    expect(countsOf(compare(svt(130), { lv: 120, fouAtk: 2000 }))).toMatchObject({ lv100: null, lv120: null, fou: null })
  })

  it('手持ちに無い騎、攻撃宝具の無い騎、比べないバーサーカーは入れない', () => {
    const holdings = new Map([[2, 1], [3, 1], [5, 1]])
    const source = data({ 1: svt(100), 2: svt(100, { attacks: [] }), 3: svt(100, { className: 'berserker' }), 5: svt(100) })

    expect(compareUpgrades(source, [], holdings, {}, view({ berserker: false })).rows.map(r => r.member.id)).toEqual([5])
  })

  it('件数の多い順に並べ、「済」は件数のある騎の後ろ', () => {
    const row = (id: number, np: number | null) => ({ member: { id }, counts: new Map([['np', np]]) })
    const rows = [row(1, null), row(2, 0), row(3, 4), row(4, 4)] as unknown as ReturnType<typeof compare>['rows']

    expect(sortByUpgrade(rows, 'np').map(r => r.member.id)).toEqual([3, 4, 2, 1])
  })
})
