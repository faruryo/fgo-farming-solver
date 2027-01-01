/** 開催中のピックアップ召喚の、対象と並び順を決める純粋関数。 */
import { isLuckyBag, type GachaServant, type Holdings } from './lucky-bag'
import type { DashboardGacha } from './master-data/types'
import type { NpRanking } from './np-top3'

/** 判定を出すピックアップ対象（★5が先） */
export const pickupTargets = (gacha: DashboardGacha): GachaServant[] =>
  gacha.pickupServants.filter(s => s.rarity === 5 || s.rarity === 4).sort((a, b) => b.rarity - a.rarity)

/** 終了した召喚を外し、福袋とピックアップ召喚に分ける。now はミリ秒 */
export const splitOpenGachas = (
  gachas: readonly DashboardGacha[],
  now: number,
): { bags: DashboardGacha[]; pickups: DashboardGacha[] } => {
  const open = gachas.filter(g => g.closedAt * 1000 > now)
  return {
    bags: open.filter(g => isLuckyBag(g.name)),
    pickups: open.filter(g => !isLuckyBag(g.name) && pickupTargets(g).length > 0),
  }
}

export type PickupMarks = {
  holdings: Holdings
  wanted: ReadonlySet<number>
  /** 「重ねなくていい」の印 */
  skipped: ReadonlySet<number>
}

/** 「重ねなくていい」で数から外す騎。印は持っている騎に付けるものなので、未所持に戻した騎の印は使わない */
export const isLeftOut = (id: number, { holdings, skipped }: PickupMarks): boolean =>
  holdings.has(id) && skipped.has(id)

export type PickupCount = { total: number; wanted: number; up: number; special: number; unowned: number }

/** judge が null は、宝具のデータが読めないとき */
export const countPickup = (
  gacha: DashboardGacha,
  marks: PickupMarks,
  judge: NpRanking['judge'] | null,
): PickupCount => {
  const { holdings, wanted } = marks
  const targets = pickupTargets(gacha)
  const kinds = targets
    .filter(s => !isLeftOut(s.id, marks))
    .map(s => {
      const result = judge?.(s.id)
      return result?.kind === 'unowned' ? result.drawn?.kind : result?.kind
    })
  return {
    total: targets.length,
    wanted: targets.filter(s => wanted.has(s.id)).length,
    up: kinds.filter(k => k === 'up').length,
    special: kinds.filter(k => k === 'special').length,
    unowned: targets.filter(s => !holdings.has(s.id)).length,
  }
}

type RatioKey = Exclude<keyof PickupCount, 'total'>

/** 割合が高いほうを先にする。誤差が出ないよう、割り算をせずに比べる */
const compareRatios = (keys: readonly RatioKey[], a: PickupCount, b: PickupCount): number =>
  keys.reduce((diff, key) => diff || Reflect.get(b, key) * a.total - Reflect.get(a, key) * b.total, 0)

export const sortPickups = (
  gachas: readonly DashboardGacha[],
  marks: PickupMarks,
  judge: NpRanking['judge'] | null,
): DashboardGacha[] => {
  const keys: RatioKey[] = judge ? ['wanted', 'up', 'special'] : ['wanted', 'unowned']
  return gachas
    .map(gacha => ({ gacha, count: countPickup(gacha, marks, judge) }))
    .sort((a, b) => compareRatios(keys, a.count, b.count) || a.gacha.closedAt - b.gacha.closedAt)
    .map(({ gacha }) => gacha)
}
