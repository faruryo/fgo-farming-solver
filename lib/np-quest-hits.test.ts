import { describe, expect, it } from 'vitest'
import { questKind } from './np-quest-hits'
import { createNpRanking, DEFAULT_NP_VIEW, ESSENCE_ATK, FOU_ATK, questHitCount, type NpView } from './np-top3'
import type { WaveEnemy, WaveQuest } from './quest-waves/types'
import type { ServantNp, ServantNpData } from './servant-np/types'

const DRAGON = 2002
const svt = (power: number, extra: Partial<ServantNp> = {}, range: 'all' | 'one' = 'one'): ServantNp => ({
  name: `鯖${power}`,
  className: 'saber',
  rarity: 5,
  attribute: 'human',
  // フォウくんの分を足して 1 になる値
  atk: [1 - FOU_ATK],
  // 宝具2 で2割伸びる
  attacks: [{ range, power: [power, power * 1.2, power * 1.2, power * 1.2, power * 1.2] }],
  specials: [],
  versus: { np: [], skill: [] },
  party: { boost: 1.5, charge: 0, card: null },
  support: [],
  ...extra,
})
const enemy = (extra: Partial<WaveEnemy> = {}): WaveEnemy => ({ hp: 100, className: 'rider', attribute: 'human', traits: [], ...extra })
const quest = (id: number, ...waves: WaveEnemy[][]): WaveQuest => ({ id, name: '', group: '', waves })
const inGroup = (group: string, base: WaveQuest): WaveQuest => ({ ...base, group })

/**
 * 手持ち 2〜4 の単体宝具は 300・200・150。対象の 1 は宝具1 で 100、宝具2 で 120 なので、そのままなら4位どまり。
 * 相手への倍率が 1.29〜1.5 なら、重ねたときだけ3位に入る
 */
const RIVALS = { 2: svt(300), 3: svt(200), 4: svt(150) }
type Setup = {
  target?: ServantNp
  quests: WaveQuest[]
  rivals?: Record<number, ServantNp>
  npLv?: number | null
  view?: Partial<NpView>
  data?: Partial<ServantNpData>
}
const judge = ({ target = svt(100), quests, rivals = RIVALS, npLv = 1, view, data }: Setup) =>
  createNpRanking(
    { servants: { 1: target, ...rivals }, affinity: {}, attributeAffinity: {}, etag: null, updatedAt: '', ...data },
    new Map([...Object.keys(rivals).map((id): [number, number] => [Number(id), 1]), ...(npLv === null ? [] : [[1, npLv] as const])]),
    {},
    { ...DEFAULT_NP_VIEW, ...view },
    quests,
  ).judge(1)
const hits = (setup: Setup) => {
  const j = judge(setup)
  return (j.kind === 'unowned' ? j.drawn : j)?.questHits
}

describe('top3 が上がる周回クエストの件数', () => {
  const dragon = enemy({ traits: [DRAGON, 300] })
  const slayer = svt(100, { versus: { np: [{ trait: String(DRAGON), rates: [1.8, 1.8, 1.8, 1.8, 1.8] }], skill: [] } })

  it('特性への特攻で上がるクエストだけを、全体の件数と一緒に数える', () => {
    expect(hits({ target: slayer, quests: [quest(1, [dragon]), quest(2, [enemy()])] })).toEqual({
      total: 2,
      count: 1,
      kinds: [{ kind: 'lv90', count: 1 }],
    })
  })

  it('1件も上がらなければ 0 件', () => {
    expect(hits({ quests: [quest(1, [dragon])] })).toEqual({ total: 1, count: 0, kinds: [] })
  })

  it.each<[string, ServantNp['versus'], number]>([
    ['宝具の特攻は、当てはまるいちばん高いものだけ（1.2 × 1.2 なら上がる）', { np: [300, DRAGON].map(t => ({ trait: String(t), rates: [1.2, 1.2] })), skill: [] }, 0],
    ['スキルの特攻は足し合わせる', { np: [], skill: [300, DRAGON].map(t => ({ anyOf: [String(t)], add: 0.2 })) }, 1],
    ['どれかに当てはまれば効く強化は、1回だけ（2回なら上がる）', { np: [], skill: [{ anyOf: ['300', String(DRAGON)], add: 0.2 }] }, 0],
    ['どれか1つに当てはまれば効く', { np: [], skill: [{ anyOf: ['999', String(DRAGON)], add: 0.4 }] }, 1],
    ['すべてを持つ相手への特攻', { np: [], skill: [{ anyOf: [`300&${DRAGON}`], add: 0.4 }] }, 1],
    ['持たない相手への特攻', { np: [], skill: [{ anyOf: [`300&!${DRAGON}`], add: 0.4 }] }, 0],
  ])('%s', (_, versus, count) => {
    expect(hits({ target: svt(100, { versus }), quests: [quest(1, [dragon])] })?.count).toBe(count)
  })

  it.each<[string, { add: number; finalAdd?: number }, number[]]>([
    ['最後のウェーブは finalAdd', { add: 0, finalAdd: 0.4 }, [1, 0]],
    ['途中のウェーブは add', { add: 0.4, finalAdd: 0 }, [0, 1]],
    ['版3のデータは、どちらも add', { add: 0.4 }, [1, 1]],
  ])('スキルの特攻は、%s を使う', (_, add, counts) => {
    const target = svt(100, { versus: { np: [], skill: [{ anyOf: [String(DRAGON)], ...add }] } })
    const last = quest(1, [enemy()], [dragon])
    const middle = quest(1, [dragon], [enemy()])
    expect([last, middle].map(q => hits({ target, quests: [q] })?.count)).toEqual(counts)
  })

  it('クラスと天地人の相性を掛ける', () => {
    const quests = [quest(1, [enemy({ attribute: 'earth' })]), quest(2, [enemy({ className: 'lancer' })]), quest(3, [enemy()])]
    const target = svt(100, { className: 'archer', attribute: 'sky' })
    const data = {
      affinity: { archer: { lancer: 1.3 } } as unknown as ServantNpData['affinity'],
      attributeAffinity: { sky: { earth: 1.3 } },
    }
    expect(hits({ target, quests, data })?.count).toBe(2)
  })

  it('敵の並びが同じで HP だけが違うクエストは1件にまとめる', () => {
    const quests = [1, 2, 3].map(hp => quest(hp, [enemy({ hp, traits: [DRAGON] })]))
    expect(hits({ target: slayer, quests })).toMatchObject({ total: 1, count: 1 })
  })

  it.each([
    ['オーディール・コール', 'ordealCall'],
    ['オーディール・コール フリークエスト', 'ordealCall'],
    ['冠位研鑽戦', 'grandDuel'],
    ['冠位名代戦', 'grandDuel'],
    ['冠位戴冠戦', 'grandDuel'],
    ['夏のイベント', 'lv90'],
  ])('group が %s のクエストは %s に数える', (group, kind) => {
    expect(questKind(group)).toBe(kind)
  })

  it('種類ごとの件数は決まった順に並べ、0件の種類は入れない', () => {
    const of = (id: number, group: string, ...traits: number[]) => inGroup(group, quest(id, [enemy({ traits })]))
    const quests = [
      of(1, 'オーディール・コール', DRAGON, 1),
      of(2, '冠位研鑽戦', 2),
      of(3, '夏のイベント', DRAGON, 3),
      of(4, '冠位名代戦', DRAGON, 4),
    ]
    expect(hits({ target: slayer, quests })?.kinds).toEqual([
      { kind: 'lv90', count: 1 },
      { kind: 'grandDuel', count: 1 },
      { kind: 'ordealCall', count: 1 },
    ])
    expect(hits({ target: slayer, quests: quests.slice(0, 2) })?.kinds).toEqual([{ kind: 'ordealCall', count: 1 }])
  })

  it('2つの役割で上がっても1件と数える', () => {
    const quests = [quest(1, [dragon], [dragon]), quest(2, [enemy()], [dragon]), quest(3, [dragon], [enemy()])]
    expect(hits({ target: slayer, quests })).toEqual({
      total: 3,
      count: 3,
      kinds: [{ kind: 'lv90', count: 3 }],
    })
    expect(hits({ target: slayer, quests, view: { role: 'midOne' } })).toEqual({
      total: 3,
      count: 2,
      kinds: [{ kind: 'lv90', count: 2 }],
    })
  })

  it.each<[string, WaveEnemy[], number]>([
    ['HP の重みで平均する', [enemy({ hp: 90, traits: [DRAGON] }), enemy({ hp: 10 })], 1],
    ['特攻の相手の HP が少なければ上がらない', [enemy({ hp: 10, traits: [DRAGON] }), enemy({ hp: 90 })], 0],
    ['敵が1体のウェーブでは比べない', [enemy({ traits: [DRAGON] })], 0],
  ])('全体宝具は、%s', (_, wave, count) => {
    const rivals = Object.fromEntries(Object.entries(RIVALS).map(([id, s]) => [id, svt(s.attacks[0]?.power[0] ?? 0, {}, 'all')]))
    expect(hits({ target: { ...slayer, attacks: svt(100, {}, 'all').attacks }, rivals, quests: [quest(1, wave)] })?.count).toBe(count)
  })

  it.each<[string, WaveEnemy[], number]>([
    ['HP の半分以上を持つ1体だけを相手にする', [enemy({ hp: 10 }), enemy({ hp: 50, traits: [DRAGON] }), enemy({ hp: 40 })], 1],
    ['半分以上を持つ敵がいなければ比べない', [enemy({ hp: 49, traits: [DRAGON] }), enemy({ hp: 48 }), enemy({ hp: 3 })], 0],
  ])('単体宝具は、%s', (_, wave, count) => {
    expect(hits({ target: slayer, quests: [quest(1, wave)] })?.count).toBe(count)
  })

  it('未所持の騎は、引いて宝具1になったときで数える', () => {
    const j = judge({ target: svt(190), npLv: null, quests: [quest(1, [enemy()])] })
    expect(j).toMatchObject({ kind: 'unowned', drawn: { questHits: { total: 1, count: 1 } } })
    expect(questHitCount(j)).toBe(1)
    // 所持していてもう3位なら、重ねて 228 で2位に上がる。宝具1の 120 は4位のまま
    expect(hits({ target: svt(190), quests: [quest(1, [enemy()])] })?.count).toBe(1)
    expect(hits({ target: svt(120), npLv: null, quests: [quest(1, [enemy()])] })?.count).toBe(0)
  })

  it('フォウくんで上げた攻撃力も、件数に入れる', () => {
    const judgeWith = (fouAtk: number) =>
      createNpRanking(
        { servants: { 1: svt(100), ...RIVALS }, affinity: {}, attributeAffinity: {}, etag: null, updatedAt: '' },
        new Map([1, 2, 3, 4].map(id => [id, 1])),
        { 1: { fouAtk } },
        DEFAULT_NP_VIEW,
        [quest(1, [enemy()])],
      ).judge(1)
    // 最終の攻撃力（黒の聖杯込み）が 1.3 倍になり、重ねたときだけ3位に入る
    expect([FOU_ATK, FOU_ATK + 0.3 * (1 + ESSENCE_ATK)].map(fou => questHitCount(judgeWith(fou)))).toEqual([0, 1])
  })

  it('差が3%より小さければ数えない', () => {
    expect(hits({ target: svt(127), quests: [quest(1, [enemy()])] })?.count).toBe(0)
    expect(hits({ target: svt(129), quests: [quest(1, [enemy()])] })?.count).toBe(1)
  })

  it.each<[string, Setup]>([
    ['宝具5', { npLv: 5, quests: [quest(1, [enemy()])] }],
    ['補助宝具', { target: svt(100, { attacks: [] }), quests: [quest(1, [enemy()])] }],
    ['比べないバーサーカー', { target: svt(100, { className: 'berserker' }), view: { berserker: false }, quests: [quest(1, [enemy()])] }],
  ])('%sは件数を持たない', (_, setup) => {
    expect(hits(setup)).toBeUndefined()
    expect(questHitCount(judge(setup))).toBe(0)
  })
})
