import type { ClassName } from '../../interfaces/atlas-academy'
import { CLASS_TRAITS, ENEMY_CLASSES, type NpCard, type NpParts, type ServantNp, type ServantNpData } from './types'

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

/** `negative` は、その特性を持たないこと */
export type TraitRef = { id: number; negative?: boolean }

type Buff = {
  name?: string
  type: string
  ckSelfIndv?: { name?: string }[]
  ckOpIndv?: TraitRef[]
  script?: object
}

export type NpSourceFunction = {
  funcType: string
  funcTargetType: string
  funcPopupText?: string
  funcquestTvals?: unknown[]
  /** いずれかの特性を持つ相手に効く */
  functvals?: TraitRef[]
  /** 内側のすべてを持つ相手に効き、外側はいずれか。空でなければ functvals より優先する */
  overWriteTvalsList?: TraitRef[][]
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
  attribute: string
  traits: { id: number }[]
  atkGrowth: number[]
  skills: NpSourceSkill[]
  classPassive: NpSourceSkill[]
  noblePhantasms: NpSourcePhantasm[]
}

export type ClassRelation = Record<string, Record<string, number>>
export type ClassAttackRate = Record<string, number>
export type AttributeRelation = Record<string, Record<string, number>>

const PLAYABLE_TYPES = new Set(['normal', 'heroine'])
const LV_CAPS = new Map([[5, 90], [4, 80], [3, 70], [2, 65], [1, 60], [0, 65]])
const CARDS = new Map<string, NpCard>([
  ['1', 'arts'], ['2', 'buster'], ['3', 'quick'], ['arts', 'arts'], ['buster', 'buster'], ['quick', 'quick'],
])
const CARD_RATES = new Map<NpCard, number>([['buster', 1.5], ['arts', 1], ['quick', 0.8]])
const CARD_TRAITS = new Map<string, NpCard>([['cardBuster', 'buster'], ['cardArts', 'arts'], ['cardQuick', 'quick']])
const SELF_TARGETS = new Set(['self', 'ptAll', 'ptOne'])
const ALLY_TARGETS = new Set(['ptAll', 'ptOne', 'ptOther', 'ptOneOther'])
const CONDITION_SCRIPTS = ['INDIVIDUALITIE', 'INDIVIDUALITIE_OR', 'HP_LOWER', 'HP_HIGHER']
// 出目、スターの数、直前の効果の成否、満腹度、敵の数
const CONDITION_SVALS = ['ActSet', 'StarHigher', 'TriggeredFuncPosition', 'TriggeredTargetBattlePointRateRange', 'TriggeredFieldCountTarget']
/** buff の script の checkIndvType。この値なら、並んだ特性をすべて持つ相手だけに効く */
const CHECK_EVERY_TRAIT = 1
const SERVANT_TRAIT = 1000
const SHADOW_SERVANT_TRAIT = 1122
const SPECIAL_BUFFS = new Set(['upDamage', 'upDamageIndividualityActiveonly', 'upDamageIndividuality'])
const CORRECTION_NPS = new Set(['damageNpIndividual', 'damageNpStateIndividualFix', 'damageNpIndividualSum'])
// 値がスターの個数・HP・ダメージ量で、% にできない
const NOT_PERCENT = new Set(['gainStar', 'regainStar', 'gainHp', 'regainHp', 'guts', 'subSelfdamage', 'addDamage'])
// 値が 1/100% 単位（ほかの効果は 1/10% 単位）
const NP_GAINS = new Set(['gainNp', 'regainNp'])
/** `special` は、味方が付ける特攻（相手はどれかの特性を持てばよい） */
type Ally = { attack: number; card: number; special?: { anyOf: string[]; add: number } }
// 宝具の色ごとの、定番のサポート2騎が掛けるスキル（Lv10）の合計。サポートで攻撃力や特攻の有無が違うので、色で分ける。
// shortcut: 手で持つ表。サポートのスキル強化が来たら直す
const ALLIES = new Map<NpCard, Ally>([
  // 光のコヤンスカヤ×2。特攻の相手は「人の力」(202) か「人間」(1001)
  ['buster', { attack: 0, card: 1, special: { anyOf: ['202', '1001'], add: 1 } }],
  // アルトリア・キャスター×2。人類の脅威への特攻は、周回クエストに該当の敵がいないので入れない
  ['arts', { attack: 0.4, card: 1 }],
  // スカサハ＝スカディ（ルーラー）×2
  ['quick', { attack: 0.4, card: 1.3 }],
])
// 黒の聖杯（最大解放）の宝具威力。最終だけに入れる（道中は NP を溜める礼装や絆礼装を付けることが多い）
const ESSENCE_NP_POWER = 0.8

// 特攻の相手の特性 ID → 画面に出す名前
const TRAIT_NAMES = new Map<number, string>([
  [1, '男性'], [2, '女性'], [201, '地の力'], [202, '人の力'], [200, '天の力'], [300, '秩序'], [301, '混沌'],
  [302, '中立'], [303, '善'], [304, '悪'], [305, '中庸'], [1000, 'サーヴァント'], [1001, '人間'], [1002, '死霊'],
  [204, '獣の力'], [1132, '鬼'], [1172, '人類の脅威'], [1177, '妖精'], [2000, '神性'], [2002, '竜'], [2004, 'ローマ'], [2005, '猛獣'],
  [2007, 'アルトリア顔'], [2009, '騎乗スキル持ち'], [2010, 'アーサー'], [2011, '天または地の力のサーヴァント'],
  [2012, '愛する者'], [2019, '魔性'], [2075, 'セイバークラスのサーヴァント'], [2076, '超巨大'], [2113, '王'],
  [2114, 'ギリシャ神話系男性'], [2666, '巨人'], [2735, '源氏'], [2781, '機械'], [2801, '愛炎状態'],
  [2632, '魔獣型サーヴァント'], [2654, '今を生きる人類'], [2795, '円卓の騎士'], [2858, '七騎士のサーヴァント'], [3005, '弱体状態'], [3010, '精神異常状態'], [3011, '毒状態'], [3012, '魅了状態'],
  [3015, 'やけど状態'], [3026, '呪い状態'], [3045, '行動不能状態'], [3049, '恐怖状態'], [10039, '過去改竄状態'],
  [10052, '電蝕状態'], [107, 'シールダー'], [135, 'ビースト'], [203, '星の力'], [1110, '蛇・竜'], [1119, '悪魔'],
  [1122, 'シャドウサーヴァント'], [2001, '人型'], [2008, 'サーヴァント（一部を除く）'],
  [2037, '天または地の力のサーヴァント'], [2040, '神性・悪魔・死霊'], [2467, '急所判明状態'],
  [3025, 'スキル封印状態'], [3039, '即死耐性ダウン状態'], [3058, '防御力アップ状態'], [3087, '拘束状態'],
  [3103, '保護対象外'], [10047, '死の渇き状態'], [10051, 'ターゲット捕捉状態'],
])

const byKey = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true })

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

const isTransform = (s: NpSourceSkill): boolean => s.functions.some(f => f.funcType === 'transformServant')

/**
 * その宝具に掛かるスキル。姿と宝具が変わる騎は、同じ枠に形態ごとのスキルを持つ。
 * 姿を変えるものは変わった後の宝具に、変えないものは同じ形態の宝具に掛かる。
 * shortcut: 形態は2つで、スキルと宝具が同じ順に並び、そのスキルに強化が無いものとする。3つ目の形態か強化が出たら、形態の番号を元データから読む。
 * 特攻は宝具ごとに分けて持たない（該当の騎に自前の特攻は無い）。形態で特攻が違う騎が出たら、attacks の側に持たせる
 */
const skillsFor = (servant: NpSourceServant, phantasm: NpSourcePhantasm): NpSourceSkill[] => {
  const num = servant.skills.find(s => isTransform(s))?.num
  const forms = servant.skills.filter(s => s.num === num).sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
  const form = phantasmsOf(servant).indexOf(phantasm)
  if (num === undefined || forms.length !== 2 || phantasmsOf(servant).length !== 2) return skillsOf(servant)
  return [
    ...skillsOf(servant).filter(s => s.num !== num),
    ...forms.filter((s, i) => (isTransform(s) ? 1 - i : i) === form),
  ]
}

const isDamage = (f: NpSourceFunction): boolean => f.funcType.startsWith('damageNp')

type Traits = ReadonlySet<number>
const traitsOf = (servant: NpSourceServant): Traits => new Set(servant.traits.map(t => t.id))
/** 味方への強化は、どの味方にも効くものだけを数える */
const ANY_ALLY: Traits = new Set()

/** 強化を受ける側が、関数の求める特性を満たすか */
const isReached = ({ functvals = [], overWriteTvalsList = [] }: NpSourceFunction, traits: Traits): boolean => {
  const meets = (trait: TraitRef) => traits.has(trait.id) !== Boolean(trait.negative)
  if (overWriteTvalsList.length > 0) return overWriteTvalsList.some(list => list.every(t => meets(t)))
  const wanted = functvals.filter(t => !t.negative)
  return functvals.filter(t => t.negative).every(t => meets(t)) && (wanted.length === 0 || wanted.some(t => meets(t)))
}

const isGated = (f: NpSourceFunction, sval: Sval, traits: Traits): boolean =>
  (f.funcquestTvals?.length ?? 0) > 0 ||
  (sval.Rate ?? 1000) < 1000 ||
  CONDITION_SVALS.some(key => Boolean(Reflect.get(sval, key))) ||
  !isReached(f, traits)

const hasConditionScript = (buff: Buff): boolean => CONDITION_SCRIPTS.some(key => key in (buff.script ?? {}))

const isConditional = (buff: Buff): boolean => (buff.ckOpIndv?.length ?? 0) > 0 || hasConditionScript(buff)

const cardsOf = (buff: Buff): NpCard[] =>
  (buff.ckSelfIndv ?? []).flatMap(trait => CARD_TRAITS.get(trait.name ?? '') ?? [])

type SelfEffect = { sval: Sval; buff: Buff }

/** 自分に掛かる無条件の効果。スキルは Lv10、宝具は攻撃の前に掛かるもの */
const selfEffects = (servant: NpSourceServant, phantasm: NpSourcePhantasm): SelfEffect[] => {
  const traits = traitsOf(servant)
  const damageAt = phantasm.functions.findIndex(f => isDamage(f))
  const all = [
    ...skillsFor(servant, phantasm).flatMap(s => s.functions).map(f => ({ f, sval: f.svals.at(-1) })),
    ...servant.classPassive.flatMap(s => s.functions).map(f => ({ f, sval: f.svals.at(0) })),
    ...phantasm.functions.slice(0, damageAt).map(f => ({ f, sval: f.svals.at(0) })),
  ]
  return all.flatMap(({ f, sval }) => {
    const buff = f.buffs?.[0]
    if (!buff || !sval || !SELF_TARGETS.has(f.funcTargetType) || isGated(f, sval, traits)) return []
    return [{ sval, buff }]
  })
}

/** 条件の無い強化だけを、種類ごとに足す */
const sumBuffs = (effects: readonly SelfEffect[], type: string, limit: (buff: Buff) => boolean): number =>
  effects
    .filter(({ buff }) => buff.type === type && !isConditional(buff) && limit(buff))
    .reduce((sum, { sval }) => sum + (sval.Value ?? 0) / 1000, 0)

const isUnlimited = (buff: Buff): boolean => (buff.ckSelfIndv?.length ?? 0) === 0

/** 宝具威力の強化の枠。`essence` は礼装の分 */
const npFactorOf = (effects: readonly SelfEffect[], essence: number): number =>
  1 + sumBuffs(effects, 'upNpdamage', isUnlimited) + essence

type Boost = Pick<NpParts, 'attack' | 'cardPower' | 'npPower'>

const selfBoost = (servant: NpSourceServant, phantasm: NpSourcePhantasm, card: NpCard): Boost => {
  const effects = selfEffects(servant, phantasm)
  const ally = ALLIES.get(card)
  return {
    attack: { self: sumBuffs(effects, 'upAtk', isUnlimited), ally: ally?.attack ?? 0 },
    cardPower: { self: sumBuffs(effects, 'upCommandall', buff => cardsOf(buff).includes(card)), ally: ally?.card ?? 0 },
    npPower: { self: sumBuffs(effects, 'upNpdamage', isUnlimited), essence: ESSENCE_NP_POWER },
  }
}

const multiplierOf = ({ attack, cardPower, npPower }: Boost, essence: number): number =>
  (1 + (attack.self + attack.ally)) * (1 + (cardPower.self + cardPower.ally)) * (1 + npPower.self + essence)

const cardOf = (phantasm: NpSourcePhantasm): NpCard | undefined => CARDS.get(String(phantasm.card).toLowerCase())

const attacksOf = (servant: NpSourceServant, phantasms: readonly NpSourcePhantasm[], classRate: number): ServantNp['attacks'] =>
  phantasms.flatMap(phantasm => {
    const damage = phantasm.functions.find(f => isDamage(f))
    const card = cardOf(phantasm)
    if (!damage || !card) return []
    const parts: NpParts = {
      card,
      np: damage.svals.map(s => (s.Value ?? 0) / 1000),
      cardRate: CARD_RATES.get(card) ?? 1,
      classRate: classRate / 1000,
      ...selfBoost(servant, phantasm, card),
    }
    // 掛ける順を変えると、丸めた4桁目がずれる騎が出る
    const base = (parts.cardRate * classRate) / 1000
    const powerWith = (essence: number) => {
      const boost = multiplierOf(parts, essence)
      return parts.np.map(np => round(np * base * boost, 4))
    }
    return [{
      range: damage.funcTargetType === 'enemyAll' ? 'all' as const : 'one' as const,
      power: powerWith(0),
      finalPower: powerWith(ESSENCE_NP_POWER),
      parts,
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
    if (!sval || !ALLY_TARGETS.has(f.funcTargetType) || isGated(f, sval, ANY_ALLY)) return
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

/** 特攻の相手を表すキー。「2002」は竜、「300&303」は秩序かつ善、「!2076」は超巨大以外 */
const targetKeysOf = ({ ckOpIndv = [], script }: Buff): string[] => {
  const keys = ckOpIndv.toSorted((a, b) => a.id - b.id).map(t => `${t.negative ? '!' : ''}${t.id}`)
  if (Reflect.get(script ?? {}, 'checkIndvType') !== CHECK_EVERY_TRAIT) return keys
  // シャドウサーヴァントはどれもサーヴァントなので、並べて書かない
  const shadow = ckOpIndv.some(t => t.id === SHADOW_SERVANT_TRAIT)
  return [keys.filter(k => !shadow || k !== String(SERVANT_TRAIT)).join('&')]
}

type SpecialBuff = ServantNp['versus']['skill'][number]

/** スキルと、宝具の攻撃の前に付く特攻。特攻は宝具の威力の強化に足して掛かるので、その分だけの倍率にする */
const specialBuffs = (servant: NpSourceServant, phantasm: NpSourcePhantasm, essence: number): SpecialBuff[] => {
  const effects = selfEffects(servant, phantasm)
  const base = npFactorOf(effects, essence)
  return effects
    .filter(({ buff }) => SPECIAL_BUFFS.has(buff.type) && !hasConditionScript(buff))
    .map(({ sval, buff }) => ({ anyOf: targetKeysOf(buff), add: (sval.Value ?? 0) / 1000 / base }))
}

const buffSpecials = (servant: NpSourceServant, phantasm: NpSourcePhantasm, essence: number): Map<string, number> => {
  const totals = new Map<string, number>()
  for (const { anyOf, add } of specialBuffs(servant, phantasm, essence))
    for (const key of anyOf) totals.set(key, (totals.get(key) ?? 1) + add)
  return totals
}

const targetsOf = (sval: Sval): number[] => {
  if (sval.TargetList?.length) return sval.TargetList
  return sval.Target ? [sval.Target] : []
}

const phantasmSpecials = (functions: readonly NpSourceFunction[]): Map<string, number> => {
  const best = new Map<string, number>()
  for (const f of functions) {
    const sval = f.svals.at(0)
    if (!sval?.Correction || !CORRECTION_NPS.has(f.funcType)) continue
    const base = f.funcType === 'damageNpIndividualSum' ? (sval.Value2 ?? 1000) / 1000 : 0
    const rate = base + sval.Correction / 1000
    for (const key of targetsOf(sval).map(String)) best.set(key, Math.max(rate, best.get(key) ?? 0))
  }
  return best
}

const growingCorrections = (functions: readonly NpSourceFunction[], key: string): number[] | undefined =>
  functions
    .find(f =>
      f.funcType === 'damageNpIndividual' &&
      String(f.svals.at(0)?.Target) === key &&
      new Set(f.svals.map(s => s.Correction)).size > 1,
    )
    ?.svals.map(s => (s.Correction ?? 0) / 1000)

/** 名前を付けていない特性が混ざるときは undefined */
const targetName = (key: string, unknownTraits: Set<number>): string | undefined => {
  const names = key.split('&').map(part => {
    const id = Number(part.replace('!', ''))
    const name = TRAIT_NAMES.get(id)
    if (name === undefined) unknownTraits.add(id)
    return name !== undefined && part.startsWith('!') ? `${name}以外` : name
  })
  return names.includes(undefined) ? undefined : names.join('かつ')
}

/** 宝具が複数あるときは、相手ごとにいちばん高い倍率を使う */
const highest = (maps: readonly Map<string, number>[]): Map<string, number> => {
  const best = new Map<string, number>()
  for (const [key, rate] of maps.flatMap(m => [...m])) best.set(key, Math.max(rate, best.get(key) ?? 0))
  return best
}

const specialsOf = (
  servant: NpSourceServant,
  phantasms: readonly NpSourcePhantasm[],
  unknownTraits: Set<number>,
  essence: number,
): ServantNp['specials'] => {
  const functions = phantasms.flatMap(n => n.functions)
  const byBuff = highest(
    phantasms.filter(n => n.functions.some(f => isDamage(f))).map(n => buffSpecials(servant, n, essence)),
  )
  const byPhantasm = phantasmSpecials(functions)
  const keys = [...new Set([...byBuff.keys(), ...byPhantasm.keys()])].sort(byKey)
  return keys.flatMap(key => {
    const buffRate = byBuff.get(key) ?? 1
    // 両方の特性が要る相手には、片方への宝具の特攻も乗る
    const rate = Math.max(1, ...key.split('&').map(part => byPhantasm.get(part) ?? 1)) * buffRate
    if (rate <= 1) return []
    const enemyClass = CLASS_TRAITS.get(Number(key))
    const target = enemyClass ?? targetName(key, unknownTraits)
    if (target === undefined) return []
    const growing = growingCorrections(functions, key)
    const rates = growing ? growing.map(c => round(c * buffRate, 2)) : Array.from({ length: 5 }, () => round(rate, 2))
    return [enemyClass ? { target, rates, enemyClass } : { target, rates }]
  })
}

/** 宝具が複数あるときは、特攻の合計がいちばん高い宝具のものを使う */
const strongestBuffs = (lists: readonly SpecialBuff[][]): SpecialBuff[] => {
  const total = (list: readonly SpecialBuff[]) => list.reduce((sum, { add }) => sum + add, 0)
  return lists.reduce((best, list) => (total(list) > total(best) ? list : best), [])
}

/**
 * 味方が付ける特攻。宝具威力の強化に足して掛かるので、本人の特攻と同じく割る。
 * 宝具が複数あるときは、威力の高くなる、宝具威力の枠がいちばん大きい宝具で割る
 */
const allySpecials = (servant: NpSourceServant, attacking: readonly NpSourcePhantasm[]): SpecialBuff[] => {
  // shortcut: `versus` は騎ごとに1つで宝具ごとに分けられないので、色の違う宝具を持つ騎には足さない
  const cards = new Set(attacking.map(n => cardOf(n)))
  const [card] = cards
  const special = card && cards.size === 1 ? ALLIES.get(card)?.special : undefined
  if (!special) return []
  const factor = (essence: number) => Math.max(...attacking.map(n => npFactorOf(selfEffects(servant, n), essence)))
  const { anyOf, add } = special
  return [{ anyOf, add: add / factor(0), finalAdd: add / factor(ESSENCE_NP_POWER) }]
}

/** `specials` と違い、名前の無い特性も落とさず、宝具の分とスキルの分を掛け合わせない */
const versusOf = (servant: NpSourceServant, phantasms: readonly NpSourcePhantasm[]): ServantNp['versus'] => {
  const functions = phantasms.flatMap(n => n.functions)
  const np = [...phantasmSpecials(functions)]
    .map(([trait, rate]) => ({
      trait,
      rates: growingCorrections(functions, trait) ?? Array.from({ length: 5 }, () => rate),
    }))
    .filter(({ rates }) => rates.some(r => r > 1))
  const attacking = phantasms.filter(n => n.functions.some(f => isDamage(f)))
  const own = strongestBuffs(attacking.map(phantasm => {
    const mid = specialBuffs(servant, phantasm, 0)
    return specialBuffs(servant, phantasm, ESSENCE_NP_POWER)
      .map(({ anyOf, add }, i) => ({ anyOf, add: mid.at(i)?.add ?? 0, finalAdd: add }))
  }))
  return {
    np: np.sort((a, b) => byKey(a.trait, b.trait)),
    skill: [...own, ...allySpecials(servant, attacking)]
      .map(({ anyOf, add, finalAdd = add }) => ({ anyOf: anyOf.filter(Boolean), add: round(add, 4), finalAdd: round(finalAdd, 4) }))
      .filter(({ anyOf, add }) => anyOf.length > 0 && add > 0),
  }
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
  const specialsWith = (essence: number) =>
    attacks.length > 0 ? specialsOf(servant, phantasms, unknownTraits, essence) : []
  // 礼装は特攻の倍率の大きさだけを変え、相手の並びは変えない
  const final = specialsWith(ESSENCE_NP_POWER)
  return {
    name: servant.name,
    className: servant.className,
    rarity: servant.rarity,
    attribute: servant.attribute,
    atk: servant.atkGrowth.slice((LV_CAPS.get(servant.rarity) ?? 90) - 1, 120),
    attacks,
    specials: specialsWith(0).map((special, i) => ({ ...special, finalRates: final.at(i)?.rates })),
    versus: attacks.length > 0 ? versusOf(servant, phantasms) : { np: [], skill: [] },
    party: partyOf(servant, phantasms),
    support: attacks.length > 0 ? [] : supportOf(phantasms),
  }
}

export const buildServantNpData = (
  source: readonly NpSourceServant[],
  relation: ClassRelation,
  attackRate: ClassAttackRate,
  attributeRelation: AttributeRelation,
): Pick<ServantNpData, 'servants' | 'affinity' | 'attributeAffinity'> & { unknownTraits: number[] } => {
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
    const row = relations.get(className) ?? new Map<string, number>()
    const others = [...row].filter(([, rate]) => rate !== 1000).map(([enemy]) => enemy)
    const enemies = [...new Set<string>([...ENEMY_CLASSES, ...others])]
    return [className, Object.fromEntries(enemies.map(e => [e, (row.get(e) ?? 1000) / 1000]))]
  })
  const attributeAffinity = Object.entries(attributeRelation).map(([attribute, row]) =>
    [attribute, Object.fromEntries(Object.entries(row).map(([enemy, rate]) => [enemy, rate / 1000]))])
  return {
    servants: Object.fromEntries(built),
    affinity: Object.fromEntries(affinity) as ServantNpData['affinity'],
    attributeAffinity: Object.fromEntries(attributeAffinity) as ServantNpData['attributeAffinity'],
    unknownTraits: [...unknownTraits].sort((a, b) => a - b),
  }
}
