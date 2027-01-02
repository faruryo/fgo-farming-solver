/**
 * 周回の強さのランキングと、強化の比較。
 * 数えるクエストと威力は「上がる周回クエストの件数」（np-quest-hits.ts）と同じ。
 */
import type { Holdings } from './lucky-bag'
import { createBattlePower, createQuestHits, distinctQuests, roleValue } from './np-quest-hits'
import {
  atkParts,
  createMembers,
  ESSENCE_ATK,
  isMid,
  isRiseAmong,
  NP_ROLES,
  roleRate,
  strengthOf,
  TOP,
  type NpMember,
  type NpRole,
  type NpView,
} from './np-top3'
import type { WaveQuest } from './quest-waves/types'
import type { ServantLevels } from './servant-levels'
import type { NpParts, ServantNpData } from './servant-np/types'

const servantsOf = (data: ServantNpData) => new Map(Object.entries(data.servants).map(([id, s]) => [Number(id), s]))

const compared = (members: Iterable<NpMember>, view: NpView): NpMember[] =>
  [...members].filter(({ servant }) => view.berserker || servant.className !== 'berserker')

/** 比べる手持ち。Lv とフォウくんは入力のとおり */
export const ownMembers = (data: ServantNpData, holdings: Holdings, levels: ServantLevels, view: NpView): NpMember[] =>
  compared(createMembers(servantsOf(data), holdings, levels, view).values(), view)

/** 全員を同じ条件（上限 Lv、フォウくん +1000、同じ宝具Lv）にする */
export const everyMember = (data: ServantNpData, npLv: 1 | 5, view: NpView): NpMember[] =>
  compared([...servantsOf(data)].map(([id, servant]) => ({ id, servant, npLv, assumed: false })), view)

/** 威力を作る掛け算の段。この順に掛けると威力の平均になる */
export type FactorKey = 'np' | 'atk' | 'classRate' | 'attack' | 'cardPower' | 'npPower' | 'enemy'
/** ratio は、同じ役割で比べた騎の中央値の何倍か */
export type Factor = { key: FactorKey; value: number; ratio: number }

export type Breakdown = {
  factors: Factor[]
  /** 強い理由（中央値より1割以上高いものを、高い順に2つまで） */
  reasons: Factor[]
  parts: NpParts
  /** 味方が付ける特攻を相性に入れているか。宝具の色が複数ある騎には、更新ジョブが足さない（build.ts の allySpecials） */
  allySpecial: boolean
  /** 宝具そのものの倍率（この宝具Lv） */
  npRate: number
  atk: { total: number; lv: number; base: number; fou: number; essence: number }
}

export type StrengthRow = {
  member: NpMember
  /** 1位を100とした強さ */
  score: number
  /** この役割で上位3騎に入るクエストの件数 */
  hits: number
  /** 内訳の無い古いデータは null */
  breakdown: Breakdown | null
}

/** 中央値より1割以上高い（割り算の誤差は許す） */
const REASON_RATIO = 1.1 - 1e-9
const REASONS = 2

type Detail = Omit<Breakdown, 'factors' | 'reasons'> & { values: { key: FactorKey; value: number }[] }

/** この役割で使う宝具の内訳。`mean` は威力の平均で、残りを割ったものが相性と特攻 */
const detailOf = (member: NpMember, role: NpRole, mean: number): Detail | null => {
  const { servant, npLv } = member
  const rate = roleRate(servant, npLv, role)
  const parts = servant.attacks.find(
    a => a.range === (role === 'finalOne' || role === 'midOne' ? 'one' : 'all') &&
      roleValue(role, a.power, a.finalPower).at(npLv - 1) === rate,
  )?.parts
  if (!parts) return null
  const essence = isMid(role) ? 0 : ESSENCE_ATK
  const level = atkParts(member)
  const total = level.base + level.fou + essence
  const npRate = parts.np.at(npLv - 1) ?? 0
  const { attack, cardPower, npPower } = parts
  return {
    parts,
    allySpecial: servant.attacks.every(a => a.parts?.card === 'buster'),
    npRate,
    atk: { ...level, total, essence },
    values: [
      { key: 'np', value: npRate * parts.cardRate },
      { key: 'atk', value: total },
      { key: 'classRate', value: parts.classRate },
      { key: 'attack', value: 1 + attack.self + attack.ally },
      { key: 'cardPower', value: 1 + cardPower.self + cardPower.ally },
      { key: 'npPower', value: 1 + npPower.self + (isMid(role) ? 0 : npPower.essence) },
      { key: 'enemy', value: mean / (rate * total) },
    ],
  }
}

const median = (values: number[]): number => {
  const sorted = values.toSorted((a, b) => a - b)
  const half = sorted.length / 2
  return ((sorted.at(Math.floor(half)) ?? 0) + (sorted.at(Math.ceil(half) - 1) ?? 0)) / 2
}

const breakdownsOf = (details: readonly (Detail | null)[]): (Breakdown | null)[] => {
  const all = details.flatMap(d => d?.values ?? [])
  const medians = new Map(
    [...new Set(all.map(v => v.key))].map(key => [key, median(all.filter(v => v.key === key).map(v => v.value))]),
  )
  return details.map(detail => {
    if (!detail) return null
    const { values, ...rest } = detail
    const factors = values.map(v => ({ ...v, ratio: v.value / (medians.get(v.key) || 1) }))
    const reasons = factors.filter(f => f.ratio >= REASON_RATIO).sort((a, b) => b.ratio - a.ratio).slice(0, REASONS)
    return { ...rest, factors, reasons }
  })
}

/** 役割で戦うウェーブすべてへの威力の平均が高い順。questTotal はその役割で数えたクエストの件数 */
export const rankStrength = (
  data: ServantNpData,
  quests: readonly WaveQuest[],
  members: readonly NpMember[],
  role: NpRole,
): { questTotal: number; rows: StrengthRow[] } => {
  const battlesByQuest = distinctQuests(quests)
    .map(({ battles }) => battles.filter(b => b.role === role))
    .filter(battles => battles.length > 0)
  const waves = battlesByQuest.reduce((sum, battles) => sum + battles.length, 0)
  const players = members.filter(m => strengthOf(m, role) > 0)
  if (waves === 0) return { questTotal: 0, rows: [] }

  const power = createBattlePower(data, strengthOf)
  const totals = new Map<number, number>()
  const hits = new Map<number, number>()
  for (const battles of battlesByQuest) {
    const inTop = new Set<number>()
    for (const battle of battles) {
      const ranked = players.map(m => ({ id: m.id, power: power(m, battle) })).sort((a, b) => b.power - a.power)
      for (const { id, power: value } of ranked) totals.set(id, (totals.get(id) ?? 0) + value)
      for (const { id } of ranked.slice(0, TOP)) inTop.add(id)
    }
    for (const id of inTop) hits.set(id, (hits.get(id) ?? 0) + 1)
  }

  const sorted = players
    .map(member => ({ member, mean: (totals.get(member.id) ?? 0) / waves }))
    .sort((a, b) => b.mean - a.mean)
  const best = sorted.at(0)?.mean || 1
  const breakdowns = breakdownsOf(sorted.map(({ member, mean }) => detailOf(member, role, mean)))
  return {
    questTotal: battlesByQuest.length,
    rows: sorted.map(({ member, mean }, i) => ({
      member,
      score: Math.round((mean / best) * 100),
      hits: hits.get(member.id) ?? 0,
      breakdown: breakdowns.at(i) ?? null,
    })),
  }
}

export const UPGRADES = ['np', 'lv100', 'lv120', 'fou'] as const
export type Upgrade = (typeof UPGRADES)[number]
const FOU_GOAL = 2000

/** その強化だけをした状態。もう届いていれば null */
const upgraded = (member: NpMember, upgrade: Upgrade): NpMember | null => {
  const { npLv, lv = 0, fouAtk = 0 } = member
  switch (upgrade) {
    case 'np': return npLv < 5 ? { ...member, npLv: npLv + 1 } : null
    case 'lv100': return lv < 100 ? { ...member, lv: 100 } : null
    case 'lv120': return lv < 120 ? { ...member, lv: 120 } : null
    case 'fou': return fouAtk < FOU_GOAL ? { ...member, fouAtk: FOU_GOAL } : null
  }
}

/** counts は上がるクエストの件数。null は「済」 */
export type UpgradeRow = { member: NpMember; counts: ReadonlyMap<Upgrade, number | null> }

/** 手持ちの攻撃宝具を持つ騎ごとに、強化を1つだけしたときに上がるクエストの件数（4つの役割を合わせる） */
export const compareUpgrades = (
  data: ServantNpData,
  quests: readonly WaveQuest[],
  holdings: Holdings,
  levels: ServantLevels,
  view: NpView,
): { questTotal: number; rows: UpgradeRow[] } => {
  const members = ownMembers(data, holdings, levels, view).filter(m => m.servant.attacks.length > 0)
  const { total, risesOf } = createQuestHits({
    quests, data, rivals: members, roles: NP_ROLES, strength: strengthOf, isRise: isRiseAmong, depth: TOP,
  })
  const countOf = (member: NpMember, upgrade: Upgrade) => {
    const after = upgraded(member, upgrade)
    return after && risesOf(member, after).count
  }
  return {
    questTotal: total,
    rows: members.map(member => ({ member, counts: new Map(UPGRADES.map(u => [u, countOf(member, u)])) })),
  }
}

/** 件数の多い順。「済」は件数のある騎の後ろ */
export const sortByUpgrade = (rows: readonly UpgradeRow[], upgrade: Upgrade): UpgradeRow[] =>
  rows.toSorted((a, b) => (b.counts.get(upgrade) ?? -1) - (a.counts.get(upgrade) ?? -1))
