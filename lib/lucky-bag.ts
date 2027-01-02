/**
 * 福袋召喚の見分けと、ほしいサーヴァント・手持ちに照らした並び順の純粋関数。
 * 元データに福袋を示す種別が無いので、召喚の名前で見分ける。
 */
import type { ClassName } from '../interfaces/atlas-academy'
import { classNames } from './class-names'
import type { DashboardGacha } from './master-data/types'
import { questHitCount, type NpJudgement } from './np-top3'
import { SERVANT_NP_LV_MAX, type ServantLevels } from './servant-levels'

export type GachaServant = DashboardGacha['pickupServants'][number]

export const LUCKY_BAG_SORT_MODES = ['unowned', 'np'] as const
/** unowned: 未所持が多い順 / np: 宝具を重ねたい順 */
export type LuckyBagSortMode = (typeof LUCKY_BAG_SORT_MODES)[number]

/** 所持しているサーヴァントの宝具Lv（未入力は null）。載っていない ID は未所持。 */
export type Holdings = ReadonlyMap<number, number | null>

export type LuckyBagCount = {
  total: number
  wanted: number
  unowned: number
  /** 所持していて、まだ宝具を重ねられる騎数（宝具Lv が未入力の騎を含む） */
  stackable: number
  maxNp: number
  /** 重ねると手持ちの top3 が上がる騎数（宝具のデータが無ければ 0） */
  up: number
  /** 特攻の相手にだけ top3 が上がる騎数（宝具のデータが無ければ 0） */
  special: number
  /** 重ねる（未所持なら引く）と top3 が上がる高難度クエストの件数の、全騎の合計（敵のデータが無ければ 0） */
  hits: number
}

/** 宝具の判定で数える騎。「重ねなくていい」の騎は入れない */
export type NpRisers = { up: ReadonlySet<number>; special: ReadonlySet<number>; hits: ReadonlyMap<number, number> }

export const npRisers = (
  ids: Iterable<number>,
  judge: (id: number) => NpJudgement,
  skip: ReadonlySet<number>,
): NpRisers => {
  // 印は持っている騎に付けるものなので、未所持に戻した騎の印は使わない
  const counted = [...ids].filter(id => !skip.has(id) || judge(id).kind === 'unowned')
  const of = (kind: string) => new Set(counted.filter(id => judge(id).kind === kind))
  return { up: of('up'), special: of('special'), hits: new Map(counted.map(id => [id, questHitCount(judge(id))])) }
}

export const isLuckyBag = (name: string): boolean => name.includes('福袋')

/** まだ召喚していない★5だけが来る「はじめまして福袋」か */
export const isFirstMeetBag = (name: string): boolean => isLuckyBag(name) && name.includes('未召喚')

/** 「福袋召喚2027(紅･全体宝具【壱】)」から括弧の中を取り出す。この形でない名前はそのまま返す。 */
export const luckyBagLabel = (name: string): string => /^福袋召喚\d*[(（]([^()（）]+)[)）]$/.exec(name)?.[1] ?? name

export const luckyBagServants = (bag: DashboardGacha): GachaServant[] =>
  bag.pickupServants.filter(s => s.rarity === 5)

/**
 * 保存値から手持ちを読む。`material` は壊れた項目や全体設定（`all`）が混ざっていてもよい。
 * `disabled` が無い項目は、データ管理の所持数（stats-logic.ts）と同じく所持とみなす。
 */
export const readHoldings = (material: Record<string, unknown>, levels: ServantLevels): Holdings => {
  const npLvs = new Map(Object.entries(levels).map(([id, level]) => [id, level.npLv]))
  return new Map(
    Object.entries(material)
      .filter(([id, state]) => /^\d+$/.test(id) && state !== null && typeof state === 'object' && !(state as { disabled?: unknown }).disabled)
      .map(([id]) => [Number(id), npLvs.get(id) ?? null]),
  )
}

export const countLuckyBag = (
  bag: DashboardGacha,
  holdings: Holdings,
  wanted: ReadonlySet<number>,
  risers?: NpRisers,
): LuckyBagCount => {
  const servants = luckyBagServants(bag)
  const owned = servants.filter(s => holdings.has(s.id)).length
  const maxNp = servants.filter(s => holdings.get(s.id) === SERVANT_NP_LV_MAX).length
  return {
    total: servants.length,
    wanted: servants.filter(s => wanted.has(s.id)).length,
    unowned: servants.length - owned,
    stackable: owned - maxNp,
    maxNp,
    up: servants.filter(s => risers?.up.has(s.id)).length,
    special: servants.filter(s => risers?.special.has(s.id)).length,
    hits: servants.reduce((sum, s) => sum + (risers?.hits.get(s.id) ?? 0), 0),
  }
}

/** 「ほしい」も top3 が上がる騎も、上がる高難度クエストのある騎もいない福袋か。対象がまだ分からない福袋は含めない */
export const isQuietBag = (count: LuckyBagCount): boolean =>
  count.total > 0 && count.wanted === 0 && count.up === 0 && count.hits === 0

type RatioKey = Exclude<keyof LuckyBagCount, 'total'>

/** 割合が高いほうを先にする比較。騎数が違っても誤差が出ないよう、割り算をせずに比べる。 */
const byHigherRatio = (key: RatioKey) => (a: LuckyBagCount, b: LuckyBagCount): number =>
  Reflect.get(b, key) * a.total - Reflect.get(a, key) * b.total

type Comparator = (a: LuckyBagCount, b: LuckyBagCount) => number

const UNOWNED_ORDER: Comparator[] = [byHigherRatio('wanted'), byHigherRatio('unowned'), (a, b) => byHigherRatio('maxNp')(b, a)]
const NP_ORDER: Comparator[] = [byHigherRatio('wanted'), byHigherRatio('hits'), byHigherRatio('up'), byHigherRatio('special'), byHigherRatio('unowned')]
/** 宝具のデータが無いときの、宝具を重ねたい順 */
const STACKABLE_ORDER: Comparator[] = [byHigherRatio('wanted'), byHigherRatio('stackable'), byHigherRatio('unowned')]

const comparatorsFor = (mode: LuckyBagSortMode, risers: NpRisers | undefined): Comparator[] => {
  if (mode !== 'np') return UNOWNED_ORDER
  return risers ? NP_ORDER : STACKABLE_ORDER
}

/** 福袋を並べる。同じ順位は元の順のまま、対象がまだ分からない福袋は最後に置く。 */
export const sortLuckyBags = (
  bags: readonly DashboardGacha[],
  mode: LuckyBagSortMode,
  holdings: Holdings,
  wanted: ReadonlySet<number>,
  risers?: NpRisers,
): DashboardGacha[] => {
  const comparators = comparatorsFor(mode, risers)
  return bags
    .map(bag => ({ bag, count: countLuckyBag(bag, holdings, wanted, risers) }))
    .sort((a, b) => {
      const empty = Number(a.count.total === 0) - Number(b.count.total === 0)
      if (empty !== 0) return empty
      return comparators.reduce((diff, compare) => diff || compare(a.count, b.count), 0)
    })
    .map(({ bag }) => bag)
}

/** はじめまして福袋の、まだ持っていない対象と、そのうち「ほしい」の騎数 */
export const firstMeetRest = (
  bag: DashboardGacha,
  holdings: Holdings,
  wanted: ReadonlySet<number>,
): { rest: GachaServant[]; wanted: number } => {
  const rest = luckyBagServants(bag).filter(s => !holdings.has(s.id))
  return { rest, wanted: rest.filter(s => wanted.has(s.id)).length }
}

const CLASS_ORDER = Object.keys(classNames.ja)

/** クラスごとに分ける。クラスが無い・知らないクラスのサーヴァントは最後にまとめる。 */
export const groupByClass = (
  servants: readonly GachaServant[],
): { className: ClassName | undefined; servants: GachaServant[] }[] => {
  const groups = new Map<ClassName | undefined, GachaServant[]>()
  for (const s of servants) {
    const key = CLASS_ORDER.includes(s.className ?? '') ? s.className : undefined
    groups.set(key, [...(groups.get(key) ?? []), s])
  }
  const rank = (className: ClassName | undefined) =>
    className === undefined ? CLASS_ORDER.length : CLASS_ORDER.indexOf(className)
  return [...groups]
    .map(([className, members]) => ({ className, servants: members }))
    .sort((a, b) => rank(a.className) - rank(b.className))
}
