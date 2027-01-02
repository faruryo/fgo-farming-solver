/**
 * 宝具を1枚重ねると手持ちの上位3騎に上がる、周回クエストの件数。
 * 敵のクラス・天地人・特性と照らして、ウェーブごとに手持ちの中だけで威力を比べる。
 */
import type { NpMember, NpRole } from './np-top3'
import type { WaveEnemy, WaveQuest } from './quest-waves/types'
import type { ServantNp, ServantNpData } from './servant-np/types'

/** この順に並べて出す */
const QUEST_KINDS = ['lv90', 'grandDuel', 'ordealCall'] as const
export type QuestKind = (typeof QUEST_KINDS)[number]

/** `group` はストームポッドのクエストなら area、それ以外はイベント名（90++ 以上） */
export const questKind = (group: string): QuestKind => {
  if (group.startsWith('オーディール・コール')) return 'ordealCall'
  // 冠位研鑽戦・冠位名代戦・冠位戴冠戦
  if (group.startsWith('冠位')) return 'grandDuel'
  return 'lv90'
}

/** total: 数えた全体の件数 / count: 上がる件数 / kinds: 種類ごとの件数（0件の種類は入れない） */
export type QuestHits = { total: number; count: number; kinds: { kind: QuestKind; count: number }[] }

/** weight はウェーブの HP に占める割合 */
type Target = { className: string; attribute: string; weight: number; has: (trait: string) => boolean }
/** 1つのウェーブを、1つの役割で比べる相手 */
export type Battle = { role: NpRole; targets: Target[] }

const battlesOf = (wave: readonly WaveEnemy[], last: boolean): Battle[] => {
  const total = wave.reduce((sum, { hp }) => sum + hp, 0)
  const targets = wave
    .map(({ hp, className, attribute, traits }): Target => {
      const owned = new Set(traits.map(String))
      return { className, attribute, weight: hp / total, has: trait => owned.has(trait) }
    })
    .toSorted((a, b) => b.weight - a.weight)
  // HP がちょうど半々の2体なら、先に載っているほうだけを相手にする
  const boss = targets.filter(t => t.weight >= 0.5).slice(0, 1)
  const battles: Battle[] = []
  if (targets.length >= 2) battles.push({ role: last ? 'finalAll' : 'midAll', targets })
  if (boss.length > 0) battles.push({ role: last ? 'finalOne' : 'midOne', targets: boss })
  return battles
}

/** 攻撃側 → 相手 → 倍率。表の無い古いデータは空にして、どの組も 1 で引けるようにする */
export const rateTable = (rates: Record<string, Record<string, number>> = {}) =>
  new Map(Object.entries(rates).map(([attacker, row]) => [attacker, new Map(Object.entries(row))]))

/** 敵のクラス・天地人・特性の並びが同じクエストは1件にまとめる（HP の違いは先に載っているほうで比べる） */
export const distinctQuests = (quests: readonly WaveQuest[]): { kind: QuestKind; battles: Battle[] }[] => {
  const byEnemies = new Map<string, WaveQuest>()
  for (const quest of quests) {
    const key = JSON.stringify(quest.waves.map(w => w.map(e => [e.className, e.attribute, e.traits])))
    if (!byEnemies.has(key)) byEnemies.set(key, quest)
  }
  return [...byEnemies.values()].map(({ group, waves }) => ({
    kind: questKind(group),
    battles: waves.flatMap((wave, i) => battlesOf(wave, i === waves.length - 1)),
  }))
}

/** 「300&303」はすべて持つこと、「!2076」は持たないこと */
const meets = (target: Target, key: string): boolean =>
  key.split('&').every(k => (k.startsWith('!') ? !target.has(k.slice(1)) : target.has(k)))

/** 道中は `mid`、最終は礼装込みの `final`。版3のデータには `final` が無いので `mid` で比べる */
export const roleValue = <T>(role: NpRole, mid: T, final: T | undefined): T =>
  role === 'midAll' || role === 'midOne' ? mid : (final ?? mid)

/** 宝具の特攻はいちばん高いもの、スキルの特攻は当てはまるものの合計を掛ける */
const specialRate = ({ versus }: ServantNp, npLv: number, target: Target, role: NpRole): number =>
  Math.max(1, ...versus.np.filter(s => meets(target, s.trait)).map(s => s.rates.at(npLv - 1) ?? 1)) *
  versus.skill
    .filter(s => s.anyOf.some(key => meets(target, key)))
    .reduce((sum, s) => sum + roleValue(role, s.add, s.finalAdd), 1)

/** 相手によらない威力（攻撃力 × 宝具の倍率）。この役割の騎でなければ 0 */
export type Strength = (member: NpMember, role: NpRole) => number

/** 1つのウェーブへの威力。相性と特攻を HP の重みで平均して掛ける */
export const createBattlePower = (data: Pick<ServantNpData, 'affinity' | 'attributeAffinity'>, strength: Strength) => {
  const classRates = rateTable(data.affinity)
  const attributeRates = rateTable(data.attributeAffinity)
  return (member: NpMember, { role, targets }: Battle): number => {
    const base = strength(member, role)
    if (base === 0) return 0
    const { servant, npLv } = member
    const rate = (t: Target) =>
      t.weight *
      (classRates.get(servant.className)?.get(t.className) ?? 1) *
      (attributeRates.get(servant.attribute)?.get(t.attribute) ?? 1) *
      specialRate(servant, npLv, t, role)
    return base * targets.reduce((sum, t) => sum + rate(t), 0)
  }
}

export type QuestHitsInput = {
  quests: readonly WaveQuest[]
  data: Pick<ServantNpData, 'affinity' | 'attributeAffinity'>
  /** 比べる手持ち */
  rivals: readonly NpMember[]
  roles: readonly NpRole[]
  strength: Strength
  /** ほかの手持ちの威力（高い順）と、強化する前後の威力から、上位3騎に上がるか */
  isRise: (others: readonly { power: number }[], now: number, next: number) => boolean
  /** 順位を決めるのに要る、ほかの手持ちの騎数 */
  depth: number
}

export const createQuestHits = ({ quests, data, rivals, roles, strength, isRise, depth }: QuestHitsInput) => {
  const power = createBattlePower(data, strength)

  const withTop = (battle: Battle) => ({
    battle,
    // 本人を除いても足りるように、1騎多く残す
    top: rivals
      .map(m => ({ id: m.id, power: power(m, battle) }))
      .filter(m => m.power > 0)
      .sort((a, b) => b.power - a.power)
      .slice(0, depth + 1),
  })
  const distinct = distinctQuests(quests).map(({ kind, battles }) => ({
    kind,
    battles: battles.filter(({ role }) => roles.includes(role)).map(battle => withTop(battle)),
  }))

  const rises = (before: NpMember, after: NpMember, { battle, top }: ReturnType<typeof withTop>): boolean => {
    const next = power(after, battle)
    return next > 0 && isRise(top.filter(m => m.id !== before.id), power(before, battle), next)
  }
  /** `before` を `after` まで強化すると上がるクエスト */
  const risesOf = (before: NpMember, after: NpMember): QuestHits => {
    const risen = distinct.filter(({ battles }) => battles.some(b => rises(before, after, b)))
    return {
      total: distinct.length,
      count: risen.length,
      kinds: QUEST_KINDS.map(kind => ({ kind, count: risen.filter(q => q.kind === kind).length }))
        .filter(({ count }) => count > 0),
    }
  }
  /** 宝具を1枚重ねると上がるクエスト */
  const hitsOf = (member: NpMember): QuestHits => risesOf(member, { ...member, npLv: member.npLv + 1 })
  return { total: distinct.length, hitsOf, risesOf }
}
