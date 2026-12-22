/**
 * lib/ap-budget.ts
 *
 * 必要AP を「所持りんご（黄金の果実＝最大AP全回復）→ 残りを聖晶石」に割り当て、
 * 不足聖晶石を課金額（円）に換算する純粋関数。AP→聖晶石→円換算の単一の換算源。
 *
 * D2: 聖晶石・黄金の果実はどちらも「最大AP全回復」。所持分の入力は黄金の果実だけで、箱から出る果実は全種を数える。
 * D3: 聖晶石単価は App Store 最大パック（¥10,000 / 168個）。価格改定で変わりうるため定数化。
 */

/** D3: App Store 最大パックの金額（円）。最大パックが最安単価。 */
export const QUARTZ_PACK_YEN = 10000
/** D3: App Store 最大パックの聖晶石個数。 */
export const QUARTZ_PACK_COUNT = 168
/** 聖晶石1個あたりの課金額（円）≒ 59.5。 */
export const QUARTZ_UNIT_YEN = QUARTZ_PACK_YEN / QUARTZ_PACK_COUNT

/** 果実の Atlas itemId → 1個の回復量。黄金 100・白銀 101・赤銅 102・青銅 104（103 は苗木）。 */
const FRUIT_AP = new Map<number, (maxAp: number) => number>([
  [100, maxAp => maxAp],
  [101, maxAp => Math.floor(maxAp / 2)],
  [102, () => 10],
  [104, () => 40],
])

/** アイテムの個数（箱から出る合計など）に含まれる果実の回復量の合計。果実以外は無視する。 */
export const computeFruitAp = (counts: ReadonlyMap<number, number>, maxAp: number): number => {
  const safeMaxAp = Math.max(1, Math.floor(maxAp))
  let total = 0
  for (const [itemId, apPerFruit] of FRUIT_AP) total += (counts.get(itemId) ?? 0) * apPerFruit(safeMaxAp)
  return total
}

export type ApBudget = {
  /** 基準となる最大AP（マスターレベル由来。聖晶石・黄金の果実1個＝この値を全回復）。 */
  maxAp: number
  /** 計画の必要AP（ソルバ出力）。 */
  needAp: number
  /** 箱から出る果実で賄う AP（必要AP が上限）。 */
  boxFruitAp: number
  /** 必要な全回復回数 = ⌈(needAp − boxFruitAp) / maxAp⌉。 */
  totalRestores: number
  /** 所持していた黄金の果実数（入力値）。 */
  goldenFruitOwned: number
  /** 実際に消費する黄金の果実数（= min(所持, 必要全回復数)）。 */
  goldenFruitUsed: number
  /** 黄金の果実で賄いきれず聖晶石で割る必要のある個数。 */
  quartzCount: number
  /** 聖晶石必要枚数を最大パック単価で金額化した目安（円、整数丸め）。 */
  yen: number
}

/**
 * 必要AP に対する AP 予算内訳を計算する。
 *
 * @param needAp           計画の必要AP（≥0）
 * @param maxAp            最大AP（マスターレベル由来。1 未満は 1 にクランプ）
 * @param goldenFruitOwned 所持黄金の果実数（≥0、端末ローカル）
 */
export const computeApBudget = (
  needAp: number,
  maxAp: number,
  goldenFruitOwned = 0,
  boxFruitAp = 0,
): ApBudget => {
  const safeMaxAp = Math.max(1, Math.floor(maxAp))
  const safeNeedAp = Math.max(0, Math.floor(needAp))
  const owned = Math.max(0, Math.floor(goldenFruitOwned))
  // shortcut: 果実は箱を開けた後に手に入るが合計で引くだけなので、最初の箱までの AP も賄えた扱いになる, 回復の不足が実際とずれると分かったら箱の順に引く
  const boxFruitApUsed = Math.min(Math.max(0, Math.floor(boxFruitAp) || 0), safeNeedAp)

  const totalRestores = Math.ceil((safeNeedAp - boxFruitApUsed) / safeMaxAp)
  const goldenFruitUsed = Math.min(owned, totalRestores)
  const quartzCount = totalRestores - goldenFruitUsed
  const yen = Math.round(quartzCount * QUARTZ_UNIT_YEN)

  return {
    maxAp: safeMaxAp,
    needAp: safeNeedAp,
    boxFruitAp: boxFruitApUsed,
    totalRestores,
    goldenFruitOwned: owned,
    goldenFruitUsed,
    quartzCount,
    yen,
  }
}

/** 自然回復で1日に貯まる AP（5分に1）。 */
export const NATURAL_AP_PER_DAY = 288

export type ApPace = {
  /** 終了までの残り日数（小数）。 */
  daysLeft: number
  /** 1日あたりに使う必要のある AP。残りが1日未満なら残り全部。 */
  apPerDay: number
  /** 自然回復で足りない分を埋める、1日あたりの全回復回数（小数。足りるなら 0）。 */
  restoresPerDay: number
}

/**
 * 必要AP を残りの会期で割った1日あたりのペース。会期が終わっている・必要AP が無いときは null。
 * 今貯まっている AP とレベルアップ回復は数えない。`boxFruitAp`（箱から出る果実の分）は回復回数からだけ引く。
 */
export const computeApPace = (needAp: number, maxAp: number, endedAtSec: number, nowSec: number, boxFruitAp = 0): ApPace | null => {
  const daysLeft = (endedAtSec - nowSec) / 86400
  // NaN もここで落とすため、「正である」の否定で判定する。
  const valid = daysLeft > 0 && needAp > 0
  if (!valid) return null
  const days = Math.max(1, daysLeft)
  const shortAp = Math.max(0, needAp - boxFruitAp - daysLeft * NATURAL_AP_PER_DAY)
  return {
    daysLeft,
    apPerDay: Math.ceil(needAp / days),
    restoresPerDay: shortAp / Math.max(1, Math.floor(maxAp)) / days,
  }
}
