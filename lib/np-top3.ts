/**
 * 宝具を1枚重ねると、手持ちの中の上位3騎（top3）に入るか、top3 の中で順位が上がるかの判定。
 * 役割と相手のクラスごとに、手持ちの中だけで威力を比べる。画面に出す値ではなく、比べるための目安。
 */
import type { Holdings } from './lucky-bag'
import { createQuestHits, rateTable, roleValue, type QuestHits } from './np-quest-hits'
import type { WaveQuest } from './quest-waves/types'
import { SERVANT_NP_LV_MAX, type ServantLevels } from './servant-levels'
import {
  CLASS_TRAITS,
  ENEMY_CLASSES,
  SERVANT_NP_VERSION,
  type EnemyClass,
  type ServantNp,
  type ServantNpData,
} from './servant-np/types'

/** finalAll: 最終・全体 / finalOne: 最終・単体 / midAll: 道中・全体 / midOne: 道中・単体 */
export const NP_ROLES = ['finalAll', 'finalOne', 'midAll', 'midOne'] as const
export type NpRole = (typeof NP_ROLES)[number]

/** mix は七騎士が混ざる相手。相性は七騎士の平均で比べる */
export const NP_ENEMIES = ['mix', ...ENEMY_CLASSES] as const
export type NpEnemy = (typeof NP_ENEMIES)[number]

/** 相手の天地人。星と獣は、相手にして倍率が変わる騎がほとんどいないので入れない */
export type NpAttribute = 'sky' | 'earth' | 'human'

const KNIGHTS = ENEMY_CLASSES.slice(0, 7)
export const TOP = 3
/** 威力の差がこの割合より小さいときは、上がったと数えない */
const MARGIN = 1.03
/** 道中で比べる騎の、味方の宝具の威力の倍率と、味方に渡す NP（%） */
const MID_BOOST = 1.2
const MID_CHARGE = 20

export const isMid = (role: NpRole): boolean => role === 'midAll' || role === 'midOne'
const roleRange = (role: NpRole) => (role === 'finalOne' || role === 'midOne' ? 'one' : 'all')

export type NpView = {
  role: NpRole | 'every'
  /** バーサーカーも比べる相手に入れるか */
  berserker: boolean
  /** 宝具Lv が未入力の★4以下を、宝具いくつとみなすか */
  unentered: 1 | 5
}

export const DEFAULT_NP_VIEW: NpView = { role: 'every', berserker: true, unentered: 1 }

/** 保存値を読む。読めない欄は既定に戻す。分ける前の道中担当（mid）は全体宝具だけだったので、道中・全体にする */
export const readNpView = (stored: unknown): NpView => {
  const value = (stored !== null && typeof stored === 'object' ? stored : {}) as Partial<Record<keyof NpView, unknown>>
  return {
    role: value.role === 'mid' ? 'midAll' : (NP_ROLES.find(r => r === value.role) ?? DEFAULT_NP_VIEW.role),
    berserker: typeof value.berserker === 'boolean' ? value.berserker : DEFAULT_NP_VIEW.berserker,
    unentered: value.unentered === 5 ? 5 : DEFAULT_NP_VIEW.unentered,
  }
}

/** この役割で比べる騎か。道中は、味方の宝具の威力か NP を上げられる騎だけ */
const playsRole = (servant: ServantNp, role: NpRole): boolean => {
  const range = roleRange(role)
  const supports = servant.party.boost >= MID_BOOST || servant.party.charge >= MID_CHARGE
  return servant.attacks.some(a => a.range === range) && (supports || !isMid(role))
}

/** 手持ちに、宝具Lv が未入力の★4以下がいるか */
export const hasUnenteredLowRarity = (data: ServantNpData, holdings: Holdings): boolean =>
  Object.entries(data.servants).some(([id, s]) => s.rarity < 5 && holdings.get(Number(id)) === null)

export type NpMember = {
  id: number
  servant: ServantNp
  /** 0 は未所持（次の1枚が宝具1） */
  npLv: number
  /** 宝具Lv が未入力で、みなした値を使っている */
  assumed: boolean
  /** 育成の入力。未入力と、未所持を引いた直後は無い */
  lv?: number
  fouAtk?: number
}

export type NpRanked = NpMember & { power: number }

/** 重ねると top3 に上がる役割。enemies はその相手、top はその中でいちばん上の順位 */
export type NpRise = { role: NpRole; enemies: NpEnemy[]; top: number }
/** 特攻の相手にだけ、重ねると top3 に上がる役割 */
export type NpSpecialRise = { role: NpRole; target: string; top: number }
/** いちばん良い相手での、重ねる前後の順位と、その上にいる手持ち（最大3騎） */
export type NpBest = { role: NpRole; enemy: NpEnemy; before: number; after: number; above: NpMember[] }

/**
 * assumedNpLv は、宝具Lv が未入力でみなした値を使ったときだけ入る。
 * questHits は、威力を比べた騎で、敵のデータを読めたときだけ入る（未所持の騎は drawn の側）
 */
export type NpJudgement = { assumedNpLv?: number; questHits?: QuestHits } & (
  /** noData: 宝具のデータが無い / max: 宝具5 / excluded: バーサーカーを比べない設定 */
  | { kind: 'noData' | 'max' | 'excluded' }
  /**
   * 未所持。drawn は、引いて宝具1・上限 Lv になったときの判定。
   * 引く前の順位は無いので best.before は Infinity、補助宝具の effects は前後とも宝具1の値
   */
  | { kind: 'unowned'; drawn?: NpJudgement }
  | { kind: 'support'; effects: { name: string; before: number; after: number }[] }
  | {
      /** up: top3 が上がる / special: 特攻の相手にだけ上がる / low: 上がらない */
      kind: 'up' | 'special' | 'low'
      assumed: boolean
      rises: NpRise[]
      specials: NpSpecialRise[]
      best: NpBest | null
      party: ServantNp['party'] | null
    }
)

/** 重ねる（未所持なら引く）と top3 が上がる周回クエストの件数。比べていない騎は 0 */
export const questHitCount = (judgement: NpJudgement): number =>
  (judgement.kind === 'unowned' ? judgement.drawn : judgement)?.questHits?.count ?? 0

export type NpRanking = {
  /** 宝具のデータが古い版で、順位が画面の説明と違う前提の値になっている */
  outdated: boolean
  /** 数えた周回クエストの件数。敵のデータを読めないときは 0 */
  questTotal: number
  /** 手持ちの上位3騎。attribute は相手の天地人で、最終の役割にだけ効く */
  top: (role: NpRole, enemy: NpEnemy, attribute?: NpAttribute) => NpRanked[]
  judge: (id: number) => NpJudgement
  /** 渡したサーヴァントのうち、重ねるとこの役割・相手の top3 に上がる騎数。drawn なら、未所持が引いて入る分も数える */
  countRisers: (ids: Iterable<number>, role: NpRole, enemy: NpEnemy, drawn?: boolean, attribute?: NpAttribute) => number
}

/** 宝具Lv 0（未所持）は 0 */
const atNpLv = (values: readonly number[], npLv: number): number => (npLv > 0 ? values.at(npLv - 1) : undefined) ?? 0

/** 上限 Lv に届いていなければ、上限 Lv まで育てたときの攻撃力で比べる */
const LV_CAPS = new Map([[5, 90], [4, 80], [3, 70], [2, 65], [1, 60], [0, 65]])
export const servantLvCap = (rarity: number): number => LV_CAPS.get(rarity) ?? 90
/** フォウくんで上げる攻撃力の最低限。+1000 まではすぐ上げられるので、届いていない騎・未入力の騎・未所持の騎は +1000 とみなす */
export const FOU_ATK = 1000
/** 黒の聖杯（最大解放・Lv100）の攻撃力。最終だけ足す */
export const ESSENCE_ATK = 2400
/** 攻撃力の内訳。`lv` は比べるときの Lv */
export const atkParts = ({ servant, lv = 0, fouAtk = 0 }: NpMember): { lv: number; base: number; fou: number } => {
  const cap = servantLvCap(servant.rarity)
  const over = Math.min(Math.max(lv - cap, 0), servant.atk.length - 1)
  return { lv: cap + over, base: servant.atk.at(over) ?? 0, fou: Math.max(fouAtk, FOU_ATK) }
}

export const roleRate = (servant: ServantNp, npLv: number, role: NpRole): number => {
  if (!playsRole(servant, role)) return 0
  const range = roleRange(role)
  return Math.max(0, ...servant.attacks.filter(a => a.range === range).map(a => atNpLv(roleValue(role, a.power, a.finalPower), npLv)))
}

const rateOf = (special: ServantNp['specials'][number] | undefined, npLv: number, role: NpRole): number =>
  special ? atNpLv(roleValue(role, special.rates, special.finalRates), npLv) : 1

const specialRate = (servant: ServantNp, npLv: number, role: NpRole, target: string | undefined): number =>
  target === undefined ? 1 : rateOf(servant.specials.find(s => s.target === target), npLv, role)

const ATTRIBUTE_TRAITS = new Map<NpAttribute, string>([['sky', '200'], ['earth', '201'], ['human', '202']])
const ENEMY_TRAITS = new Map([...CLASS_TRAITS].map(([trait, enemy]) => [enemy, String(trait)]))

/** クラスへの特攻（そのクラスの相手なら必ず乗る）と、天地人を選んだときは、その特性への特攻 */
const enemySpecialRate = (servant: ServantNp, npLv: number, role: NpRole, enemy: EnemyClass, attribute?: NpAttribute): number => {
  // 版の古いデータには versus が無い
  const versus: ServantNp['versus'] | undefined = servant.versus
  if (!attribute || !versus) return rateOf(servant.specials.find(s => s.enemyClass === enemy), npLv, role)
  // スキルの特攻は足し算なので、クラスと天地人に当たるものをまとめて足す。別の特性も要るもの（「&」）と、除くもの（「!」）は見ない
  const traits = new Set([ENEMY_TRAITS.get(enemy), ATTRIBUTE_TRAITS.get(attribute)])
  const np = Math.max(1, ...versus.np.filter(s => traits.has(s.trait)).map(s => atNpLv(s.rates, npLv)))
  return np * versus.skill
    .filter(s => s.anyOf.some(trait => traits.has(trait)))
    .reduce((sum, s) => sum + roleValue(role, s.add, s.finalAdd), 1)
}

type AffinityTable = ReturnType<typeof rateTable>

/** 相手への相性と特攻。mix は七騎士の平均 */
const enemyRate = (affinity: AffinityTable, servant: ServantNp, npLv: number, role: NpRole, enemy: NpEnemy, attribute?: NpAttribute): number => {
  const enemies = enemy === 'mix' ? KNIGHTS : [enemy]
  const rates = enemies.map(e => (affinity.get(servant.className)?.get(e) ?? 1) * enemySpecialRate(servant, npLv, role, e, attribute))
  return rates.reduce((sum, rate) => sum + rate, 0) / rates.length
}

type Rank = { before: number; after: number; above: NpMember[] }

/** 1枚重ねる前と後の順位。now が 0 の未所持は引く前の順位が無いので、3位以内に入れば上がったと数える */
const rankAmong = (others: readonly { power: number }[], now: number, next: number): Omit<Rank, 'above'> => {
  const before = now === 0 ? Infinity : 1 + others.filter(m => m.power > now).length
  return { before, after: Math.min(before, 1 + others.filter(m => m.power * MARGIN > next).length) }
}

/** 相手によらない威力（攻撃力 × 宝具の倍率）。最終は黒の聖杯の攻撃力も足す */
export const strengthOf = (member: NpMember, role: NpRole): number => {
  const { base, fou } = atkParts(member)
  return roleRate(member.servant, member.npLv, role) * (base + fou + (isMid(role) ? 0 : ESSENCE_ATK))
}

/** 手持ちを、宝具Lv を決めた形にする。宝具のデータが無いサーヴァントは入れない */
export const createMembers = (
  servants: ReadonlyMap<number, ServantNp>,
  holdings: Holdings,
  levels: ServantLevels,
  view: NpView,
): Map<number, NpMember> => {
  const byId = new Map(Object.entries(levels).map(([id, level]) => [Number(id), level]))
  return new Map(
    [...holdings].flatMap(([id, npLv]): [number, NpMember][] => {
      const servant = servants.get(id)
      if (!servant) return []
      const assumedLv = servant.rarity < 5 ? view.unentered : 1
      const level = byId.get(id)
      return [[id, { id, servant, npLv: npLv ?? assumedLv, assumed: npLv === null, lv: level?.lv, fouAtk: level?.fouAtk }]]
    }),
  )
}

/** 役割・相手・特攻の相手・天地人ごとの順位表。同じ表は1度だけ作る */
const createRankTable = (members: readonly NpMember[], data: ServantNpData) => {
  const affinity = rateTable(data.affinity)
  const attributeAffinity = rateTable(data.attributeAffinity)
  const power = (member: NpMember, npLv: number, role: NpRole, enemy: NpEnemy, target?: string, chosen?: NpAttribute): number => {
    const { servant } = member
    // 道中の敵は HP が低く1割の差を気にする場面が少ないので、天地人（相性と特攻）は最終にだけ掛ける
    const attribute = isMid(role) ? undefined : chosen
    return strengthOf({ ...member, npLv }, role) *
      enemyRate(affinity, servant, npLv, role, enemy, attribute) *
      specialRate(servant, npLv, role, target) *
      ((attribute && attributeAffinity.get(servant.attribute)?.get(attribute)) ?? 1)
  }

  const tables = new Map<string, NpRanked[]>()
  const table = (role: NpRole, enemy: NpEnemy, target?: string, attribute?: NpAttribute): NpRanked[] => {
    const key = [role, enemy, target ?? '', attribute ?? ''].join('|')
    const known = tables.get(key)
    if (known) return known
    const ranked = members
      .map(m => ({ ...m, power: power(m, m.npLv, role, enemy, target, attribute) }))
      .filter(m => m.power > 0)
      .sort((a, b) => b.power - a.power)
    tables.set(key, ranked)
    return ranked
  }

  /** 1枚重ねる前と後の順位と、後の順位の上にいる手持ち。この役割の宝具を持たなければ null */
  const rank = (member: NpMember, role: NpRole, enemy: NpEnemy, target?: string, attribute?: NpAttribute): Rank | null => {
    const next = power(member, member.npLv + 1, role, enemy, target, attribute)
    if (next === 0) return null
    const others = table(role, enemy, target, attribute).filter(m => m.id !== member.id)
    const ranks = rankAmong(others, power(member, member.npLv, role, enemy, target, attribute), next)
    return { ...ranks, above: others.slice(0, ranks.after - 1) }
  }
  return { table, rank }
}
type RankTable = ReturnType<typeof createRankTable>

const isRise = <R extends Omit<Rank, 'above'>>(r: R | null): r is R => r !== null && r.after <= TOP && r.after < r.before

export const isRiseAmong = (others: readonly { power: number }[], now: number, next: number): boolean =>
  isRise(rankAmong(others, now, next))

/** 役割ひとつについて、上がる相手と、いちばん良い相手での順位 */
const judgeRole = ({ rank }: RankTable, member: NpMember, role: NpRole): { rise: NpRise | null; best: NpBest | null } => {
  const ranks = NP_ENEMIES.flatMap(enemy => {
    const r = rank(member, role, enemy)
    return r ? [{ enemy, role, ...r }] : []
  })
  const up = ranks.filter(r => isRise(r))
  return {
    rise: up.length > 0 ? { role, enemies: up.map(r => r.enemy), top: Math.min(...up.map(r => r.after)) } : null,
    best: ranks.toSorted((a, b) => a.after - b.after).at(0) ?? null,
  }
}

const judgeSpecials = ({ rank }: RankTable, member: NpMember, role: NpRole): NpSpecialRise[] =>
  member.servant.specials.filter(s => s.enemyClass === undefined).flatMap(({ target }) => {
    const tops = NP_ENEMIES.flatMap(enemy => {
      const r = rank(member, role, enemy, target)
      return isRise(r) ? [r.after] : []
    })
    return tops.length > 0 ? [{ role, target, top: Math.min(...tops) }] : []
  })

const judgeAttack = (table: RankTable, member: NpMember, roles: readonly NpRole[]): NpJudgement => {
  const results = roles.map(role => judgeRole(table, member, role))
  const rises = results.flatMap(r => r.rise ?? [])
  const specials = roles
    .filter(role => !rises.some(r => r.role === role))
    .flatMap(role => judgeSpecials(table, member, role))
  const best = results.flatMap(r => r.best ?? []).sort((a, b) => a.after - b.after).at(0)
  let kind: 'up' | 'special' | 'low' = 'low'
  if (rises.length > 0) kind = 'up'
  else if (specials.length > 0) kind = 'special'
  return {
    kind,
    assumed: member.assumed,
    rises,
    specials,
    best: best ? { ...best, above: best.above.slice(0, TOP) } : null,
    party: roles.some(role => isMid(role) && playsRole(member.servant, role)) ? member.servant.party : null,
  }
}

const judgeSupport = ({ servant, npLv }: NpMember): NpJudgement => ({
  kind: 'support',
  effects: servant.support.map(({ name, values }) => ({
    name,
    before: atNpLv(values, Math.max(npLv, 1)),
    after: atNpLv(values, npLv + 1),
  })),
})

export const createNpRanking = (
  data: ServantNpData,
  holdings: Holdings,
  levels: ServantLevels,
  view: NpView,
  /** 周回クエストの敵。読めなければ null で、件数を出さない */
  quests: readonly WaveQuest[] | null = null,
): NpRanking => {
  const servants = new Map(Object.entries(data.servants).map(([id, servant]) => [Number(id), servant]))
  const members = createMembers(servants, holdings, levels, view)
  const compared = ({ servant }: NpMember) => view.berserker || servant.className !== 'berserker'
  const rivals = [...members.values()].filter(m => compared(m))
  const ranks = createRankTable(rivals, data)
  const roles: readonly NpRole[] = view.role === 'every' ? NP_ROLES : [view.role]
  const questHits =
    quests && createQuestHits({ quests, data, rivals, roles, strength: strengthOf, isRise: isRiseAmong, depth: TOP })

  const judgeMember = (member: NpMember): NpJudgement => {
    if (member.npLv >= SERVANT_NP_LV_MAX) return { kind: 'max' }
    if (member.servant.attacks.length === 0) return judgeSupport(member)
    if (!compared(member)) return { kind: 'excluded' }
    const judgement = judgeAttack(ranks, member, roles)
    return questHits ? { ...judgement, questHits: questHits.hitsOf(member) } : judgement
  }

  const unownedMember = (id: number): NpMember | undefined => {
    const servant = servants.get(id)
    return servant && { id, servant, npLv: 0, assumed: false }
  }

  const judgeDrawn = (id: number): NpJudgement => {
    const member = unownedMember(id)
    return member ? judgeMember(member) : { kind: 'noData' }
  }

  const judge = (id: number): NpJudgement => {
    if (!holdings.has(id)) return { kind: 'unowned', drawn: judgeDrawn(id) }
    const member = members.get(id)
    if (!member) return { kind: 'noData' }
    const judgement = judgeMember(member)
    return member.assumed ? { ...judgement, assumedNpLv: member.npLv } : judgement
  }
  const judged = new Map<number, NpJudgement>()

  return {
    outdated: data.version !== SERVANT_NP_VERSION,
    questTotal: questHits?.total ?? 0,
    top: (role, enemy, attribute) => ranks.table(role, enemy, undefined, attribute).slice(0, TOP),
    // 印を付けるたびに判定し直さないように、1騎ずつ覚えておく
    judge: id => {
      const result = judged.get(id) ?? judge(id)
      judged.set(id, result)
      return result
    },
    countRisers: (ids, role, enemy, drawn = false, attribute) =>
      [...new Set(ids)].filter(id => {
        const member = members.get(id) ?? (drawn ? unownedMember(id) : undefined)
        if (!member || member.npLv >= SERVANT_NP_LV_MAX || !compared(member)) return false
        return isRise(ranks.rank(member, role, enemy, undefined, attribute))
      }).length,
  }
}
