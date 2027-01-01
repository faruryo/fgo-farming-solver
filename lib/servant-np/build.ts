import type { ClassName } from '../../interfaces/atlas-academy'
import { ENEMY_CLASSES, type EnemyClass, type NpCard, type ServantNp, type ServantNpData } from './types'

type Sval = {
  Value?: number
  Value2?: number
  Rate?: number
  Turn?: number
  Count?: number
  Correction?: number
  ActSet?: number
  Target?: number
  TargetList?: number[]
}

type Buff = {
  name?: string
  type: string
  ckSelfIndv?: { name?: string }[]
  ckOpIndv?: { id: number }[]
  script?: object
}

export type NpSourceFunction = {
  funcType: string
  funcTargetType: string
  funcPopupText?: string
  funcquestTvals?: unknown[]
  buffs?: Buff[]
  svals: Sval[]
}

type Ranked = { id: number; strengthStatus?: number; priority?: number }

export type NpSourcePhantasm = Ranked & { card: string; name: string; functions: NpSourceFunction[] }

export type NpSourceSkill = Ranked & { num?: number; functions: NpSourceFunction[] }

export type NpSourceServant = {
  id: number
  collectionNo: number
  name: string
  type?: string
  className: ClassName
  rarity: number
  atkGrowth: number[]
  skills: NpSourceSkill[]
  classPassive: NpSourceSkill[]
  noblePhantasms: NpSourcePhantasm[]
}

export type ClassRelation = Record<string, Record<string, number>>
export type ClassAttackRate = Record<string, number>

const PLAYABLE_TYPES = new Set(['normal', 'heroine'])
const LV_CAPS = new Map([[5, 90], [4, 80], [3, 70], [2, 65], [1, 60], [0, 65]])
const CARDS = new Map<string, NpCard>([
  ['1', 'arts'], ['2', 'buster'], ['3', 'quick'], ['arts', 'arts'], ['buster', 'buster'], ['quick', 'quick'],
])
const CARD_RATES = new Map<NpCard, number>([['buster', 1.5], ['arts', 1], ['quick', 0.8]])
const CARD_TRAITS = new Map<string, NpCard>([['cardBuster', 'buster'], ['cardArts', 'arts'], ['cardQuick', 'quick']])
const SELF_TARGETS = new Set(['self', 'ptAll', 'ptOne'])
const ALLY_TARGETS = new Set(['ptAll', 'ptOne', 'ptOther', 'ptOneOther'])
const CONDITION_SCRIPTS = ['INDIVIDUALITIE', 'INDIVIDUALITIE_OR', 'HP_LOWER']
const SPECIAL_BUFFS = new Set(['upDamage', 'upDamageIndividualityActiveonly', 'upDamageIndividuality'])
const CORRECTION_NPS = new Set(['damageNpIndividual', 'damageNpStateIndividualFix', 'damageNpIndividualSum'])
// 値がスターの個数・HP・ダメージ量で、% にできない
const NOT_PERCENT = new Set(['gainStar', 'regainStar', 'gainHp', 'regainHp', 'guts', 'subSelfdamage', 'addDamage'])
// 値が 1/100% 単位（ほかの効果は 1/10% 単位）
const NP_GAINS = new Set(['gainNp', 'regainNp'])

// クラスを表す特性 ID
const CLASS_TRAITS = new Map<number, EnemyClass>([
  [100, 'saber'], [101, 'lancer'], [102, 'archer'], [103, 'rider'], [104, 'caster'], [105, 'assassin'],
  [106, 'berserker'], [108, 'ruler'], [109, 'alterEgo'], [110, 'avenger'], [115, 'moonCancer'],
  [117, 'foreigner'], [120, 'pretender'],
])

// 特攻の相手の特性 ID → 画面に出す名前
const TRAIT_NAMES = new Map<number, string>([
  [1, '男性'], [2, '女性'], [201, '地の力'], [202, '人の力'], [200, '天の力'], [300, '秩序'], [301, '混沌'],
  [302, '中立'], [303, '善'], [304, '悪'], [305, '中庸'], [1000, 'サーヴァント'], [1001, '人間'], [1002, '死霊'],
  [1132, '鬼'], [1172, '人類の脅威'], [2000, '神性'], [2002, '竜'], [2004, 'ローマ'], [2005, '猛獣'],
  [2007, 'アルトリア顔'], [2009, '騎乗スキル持ち'], [2010, 'アーサー'], [2011, '天または地の力のサーヴァント'],
  [2012, '愛する者'], [2019, '魔性'], [2075, 'セイバークラスのサーヴァント'], [2076, '超巨大'], [2113, '王'],
  [2114, 'ギリシャ神話系男性'], [2666, '巨人'], [2735, '源氏'], [2781, '機械'], [2801, '愛炎状態'],
  [2858, '七騎士のサーヴァント'], [3005, '弱体状態'], [3010, '精神異常状態'], [3011, '毒状態'], [3012, '魅了状態'],
  [3015, 'やけど状態'], [3026, '呪い状態'], [3045, '行動不能状態'], [3049, '恐怖状態'], [10039, '過去改竄状態'],
  [10052, '電蝕状態'], [107, 'シールダー'], [135, 'ビースト'], [203, '星の力'], [1110, '蛇・竜'], [1119, '悪魔'],
  [1122, 'シャドウサーヴァント'], [2001, '人型'], [2008, 'サーヴァント（一部を除く）'],
  [2037, '天または地の力のサーヴァント'], [2040, '神性・悪魔・死霊'], [2467, '急所判明状態'],
  [3025, 'スキル封印状態'], [3039, '即死耐性ダウン状態'], [3058, '防御力アップ状態'], [3087, '拘束状態'],
  [3103, '保護対象外'], [10047, '死の渇き状態'], [10051, 'ターゲット捕捉状態'],
])

const round = (value: number, digits: number): number => Number(value.toFixed(digits))

// 並びは key が最初に出た順のまま残す（味方への強化は先頭の宝具を見る）
const strongest = <T extends Ranked>(items: readonly T[], key: (item: T) => string): T[] => {
  const best = new Map<string, T>()
  const newer = (a: T, b: T) =>
    (a.strengthStatus ?? 0) - (b.strengthStatus ?? 0) || (a.priority ?? 0) - (b.priority ?? 0) || a.id - b.id
  for (const item of items) {
    const current = best.get(key(item))
    if (!current || newer(item, current) > 0) best.set(key(item), item)
  }
  return [...best.values()]
}

const phantasmsOf = (servant: NpSourceServant): NpSourcePhantasm[] =>
  strongest(servant.noblePhantasms.filter(n => n.functions.length > 0), n => `${n.card}|${n.name}`)

const skillsOf = (servant: NpSourceServant): NpSourceSkill[] => strongest(servant.skills, s => String(s.num))

const isDamage = (f: NpSourceFunction): boolean => f.funcType.startsWith('damageNp')

const isGated = (f: NpSourceFunction, sval: Sval): boolean =>
  (f.funcquestTvals?.length ?? 0) > 0 || (sval.Rate ?? 1000) < 1000 || Boolean(sval.ActSet)

const isConditional = (buff: Buff): boolean =>
  (buff.ckOpIndv?.length ?? 0) > 0 || CONDITION_SCRIPTS.some(key => key in (buff.script ?? {}))

const cardsOf = (buff: Buff): NpCard[] =>
  (buff.ckSelfIndv ?? []).flatMap(trait => CARD_TRAITS.get(trait.name ?? '') ?? [])

const selfBoost = (servant: NpSourceServant, phantasm: NpSourcePhantasm, card: NpCard): number => {
  let attack = 0
  let cardPower = 0
  let npPower = 0
  const add = (f: NpSourceFunction, sval: Sval | undefined) => {
    const buff = f.buffs?.[0]
    if (!buff || !sval || !SELF_TARGETS.has(f.funcTargetType) || isGated(f, sval) || isConditional(buff)) return
    const value = (sval.Value ?? 0) / 1000
    const selfLimited = (buff.ckSelfIndv?.length ?? 0) > 0
    if (buff.type === 'upAtk' && !selfLimited) attack += value
    else if (buff.type === 'upNpdamage' && !selfLimited) npPower += value
    else if (buff.type === 'upCommandall' && cardsOf(buff).includes(card)) cardPower += value
  }
  for (const skill of skillsOf(servant)) for (const f of skill.functions) add(f, f.svals.at(-1))
  for (const skill of servant.classPassive) for (const f of skill.functions) add(f, f.svals.at(0))
  const damageAt = phantasm.functions.findIndex(f => isDamage(f))
  for (const f of phantasm.functions.slice(0, damageAt)) add(f, f.svals.at(0))
  return (1 + attack) * (1 + cardPower) * (1 + npPower)
}

const attacksOf = (servant: NpSourceServant, phantasms: readonly NpSourcePhantasm[], classRate: number): ServantNp['attacks'] =>
  phantasms.flatMap(phantasm => {
    const damage = phantasm.functions.find(f => isDamage(f))
    const card = CARDS.get(String(phantasm.card).toLowerCase())
    if (!damage || !card) return []
    const base = ((CARD_RATES.get(card) ?? 1) * classRate) / 1000
    const boost = selfBoost(servant, phantasm, card)
    return [{
      range: damage.funcTargetType === 'enemyAll' ? 'all' as const : 'one' as const,
      power: damage.svals.map(s => round(((s.Value ?? 0) / 1000) * base * boost, 4)),
    }]
  })

const bestCard = (cards: ReadonlyMap<NpCard, number>): NpCard | null =>
  [...cards].sort(([, a], [, b]) => b - a).at(0)?.[0] ?? null

// 宝具の効果は、形違いがあっても先頭の1つだけを数える（重ねて数えないため）
const partyOf = (servant: NpSourceServant, phantasms: readonly NpSourcePhantasm[]): ServantNp['party'] => {
  let attack = 0
  let npPower = 0
  let charge = 0
  const cards = new Map<NpCard, number>()
  const add = (f: NpSourceFunction, sval: Sval | undefined) => {
    if (!sval || !ALLY_TARGETS.has(f.funcTargetType) || isGated(f, sval)) return
    if (f.funcType === 'gainNp') {
      charge += (sval.Value ?? 0) / 100
      return
    }
    const buff = f.buffs?.[0]
    if (!buff || isConditional(buff)) return
    const value = (sval.Value ?? 0) / 1000
    if (buff.type === 'upAtk') attack += value
    else if (buff.type === 'upNpdamage') npPower += value
    else if (buff.type === 'upCommandall')
      for (const card of cardsOf(buff)) cards.set(card, (cards.get(card) ?? 0) + value)
  }
  for (const skill of skillsOf(servant)) for (const f of skill.functions) add(f, f.svals.at(-1))
  for (const f of phantasms.at(0)?.functions ?? []) add(f, f.svals.at(0))
  const cardPower = Math.max(0, ...cards.values())
  return {
    boost: round((1 + attack) * (1 + cardPower) * (1 + npPower), 2),
    charge: Math.round(charge),
    card: bestCard(cards),
  }
}

const skillSpecials = (servant: NpSourceServant): Map<number, number> => {
  const totals = new Map<number, number>()
  const functions = skillsOf(servant).flatMap(s => s.functions)
  for (const f of functions) {
    const buff = f.buffs?.[0]
    const sval = f.svals.at(-1)
    if (!buff || !sval || !SPECIAL_BUFFS.has(buff.type) || !SELF_TARGETS.has(f.funcTargetType)) continue
    if ((f.funcquestTvals?.length ?? 0) > 0 || (sval.Rate ?? 1000) < 1000) continue
    for (const { id } of buff.ckOpIndv ?? []) totals.set(id, (totals.get(id) ?? 0) + (sval.Value ?? 0) / 1000)
  }
  return totals
}

const targetsOf = (sval: Sval): number[] => {
  if (sval.TargetList?.length) return sval.TargetList
  return sval.Target ? [sval.Target] : []
}

const phantasmSpecials = (functions: readonly NpSourceFunction[]): Map<number, number> => {
  const best = new Map<number, number>()
  for (const f of functions) {
    const sval = f.svals.at(0)
    if (!sval?.Correction || !CORRECTION_NPS.has(f.funcType)) continue
    const base = f.funcType === 'damageNpIndividualSum' ? (sval.Value2 ?? 1000) / 1000 : 0
    const rate = base + sval.Correction / 1000
    for (const id of targetsOf(sval)) best.set(id, Math.max(rate, best.get(id) ?? 0))
  }
  return best
}

const growingCorrections = (functions: readonly NpSourceFunction[], trait: number): number[] | undefined =>
  functions
    .find(f =>
      f.funcType === 'damageNpIndividual' &&
      f.svals.at(0)?.Target === trait &&
      new Set(f.svals.map(s => s.Correction)).size > 1,
    )
    ?.svals.map(s => (s.Correction ?? 0) / 1000)

const specialsOf = (
  servant: NpSourceServant,
  phantasms: readonly NpSourcePhantasm[],
  unknownTraits: Set<number>,
): ServantNp['specials'] => {
  const functions = phantasms.flatMap(n => n.functions)
  const bySkill = skillSpecials(servant)
  const byPhantasm = phantasmSpecials(functions)
  const traits = [...new Set([...bySkill.keys(), ...byPhantasm.keys()])].sort((a, b) => a - b)
  return traits.flatMap(trait => {
    const skill = 1 + (bySkill.get(trait) ?? 0)
    const rate = (byPhantasm.get(trait) ?? 1) * skill
    if (rate <= 1) return []
    const enemyClass = CLASS_TRAITS.get(trait)
    const target = enemyClass ?? TRAIT_NAMES.get(trait)
    if (target === undefined) {
      unknownTraits.add(trait)
      return []
    }
    const growing = growingCorrections(functions, trait)
    const rates = growing ? growing.map(c => round(c * skill, 2)) : Array.from({ length: 5 }, () => round(rate, 2))
    return [enemyClass ? { target, rates, enemyClass } : { target, rates }]
  })
}

const supportEffect = (f: NpSourceFunction): ServantNp['support'] => {
  const buff = f.buffs?.[0]
  const kind = buff?.type ?? f.funcType
  if (isDamage(f) || f.funcType === 'none' || NOT_PERCENT.has(kind)) return []
  const name = buff?.name || f.funcPopupText || f.funcType
  const values = f.svals.map(s => (s.Value ?? 0) / (NP_GAINS.has(kind) ? 100 : 10))
  const first = values.at(0)
  // 確率やターンだけが伸びる効果は、値が変わらないので出さない
  if (!first || first >= 150 || name.includes('HP') || new Set(values).size === 1) return []
  return [{ name, values }]
}

const supportOf = (phantasms: readonly NpSourcePhantasm[]): ServantNp['support'] =>
  phantasms.flatMap(n => n.functions).flatMap(f => supportEffect(f)).slice(0, 2)

const servantNpOf = (servant: NpSourceServant, classRate: number, unknownTraits: Set<number>): ServantNp => {
  const phantasms = phantasmsOf(servant)
  const attacks = attacksOf(servant, phantasms, classRate)
  return {
    name: servant.name,
    className: servant.className,
    rarity: servant.rarity,
    atk: servant.atkGrowth.slice((LV_CAPS.get(servant.rarity) ?? 90) - 1, 120),
    attacks,
    specials: attacks.length > 0 ? specialsOf(servant, phantasms, unknownTraits) : [],
    party: partyOf(servant, phantasms),
    support: attacks.length > 0 ? [] : supportOf(phantasms),
  }
}

export const buildServantNpData = (
  source: readonly NpSourceServant[],
  relation: ClassRelation,
  attackRate: ClassAttackRate,
): Pick<ServantNpData, 'servants' | 'affinity'> & { unknownTraits: number[] } => {
  const rates = new Map(Object.entries(attackRate))
  const relations = new Map(Object.entries(relation).map(([name, row]) => [name, new Map(Object.entries(row))]))
  const unknownTraits = new Set<number>()
  const built = source.flatMap((servant): [string, ServantNp][] => {
    const classRate = rates.get(servant.className)
    if (!PLAYABLE_TYPES.has(servant.type ?? '') || servant.collectionNo <= 0) return []
    if (classRate === undefined || !relations.has(servant.className)) return []
    return [[String(servant.id), servantNpOf(servant, classRate, unknownTraits)]]
  })
  const affinity = [...new Set(built.map(([, s]) => s.className))].map(className => {
    const row = relations.get(className)
    return [className, Object.fromEntries(ENEMY_CLASSES.map(e => [e, (row?.get(e) ?? 1000) / 1000]))]
  })
  return {
    servants: Object.fromEntries(built),
    affinity: Object.fromEntries(affinity) as ServantNpData['affinity'],
    unknownTraits: [...unknownTraits].sort((a, b) => a - b),
  }
}
