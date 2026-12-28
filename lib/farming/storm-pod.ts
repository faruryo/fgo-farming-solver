import { questConsumesPod } from '../quest-consumes-pod'
import { timeToGoal } from '../bond/progress'

/** ストーム・ポッドの手持ち上限（クイックプリセット用）。 */
export const STORM_POD_STOCK_CAP = 9

/**
 * `maxPods` パラメータを正規化する。
 * 0 以上の有限数値は整数へ切り捨てて返し、未指定・負数・非有限値は無制限 (`undefined`) とみなす。
 */
export const normalizeMaxPods = (value: number | undefined): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined
  }
  return Math.floor(value)
}

/**
 * クエリパラメータ `maxPods` をパースする。
 * 0 以上の整数文字列のみ受け付け、空文字・不正値は無制限 (`undefined`) を返す。
 */
export const parseMaxPodsParam = (raw: string | null | undefined): number | undefined => {
  if (raw == null) return undefined
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return undefined
  const parsed = Number.parseInt(trimmed, 10)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined
}

/**
 * `localStorage` に保存された `farming/maxPods` を安全に復元する。
 * `null` は「制限なし」、0 以上の整数はその上限値。壊れた値や負数は `null` へフォールバックする。
 */
export const parseStoredMaxPods = (raw: unknown): number | null => {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : null
  }
  if (typeof raw === 'string') {
    const parsed = parseMaxPodsParam(raw)
    return parsed !== undefined ? parsed : null
  }
  return null
}

/**
 * 1 周あたりのストーム・ポッド消費数を返す（ポッド無料対象クエストは 0）。
 */
export const questPodCost = (
  quest: { id: string; area: string | null | undefined },
  podFreeQuestIds?: ReadonlySet<string>,
): number => {
  if (!questConsumesPod(quest.area)) return 0
  if (podFreeQuestIds?.has(quest.id)) return 0
  return 1
}

/**
 * 周回計画に含まれるポッド消費クエストの合計周回数（＝必要ストーム・ポッド数）を集計する。
 */
export const computeTotalPods = (
  quests: readonly { id: string; area: string; lap: number }[],
  podFreeQuestIds?: ReadonlySet<string>,
): number =>
  quests.reduce((acc, q) => {
    if (q.lap <= 0) return acc
    return acc + questPodCost(q, podFreeQuestIds) * q.lap
  }, 0)

export type ResultPodSummary = {
  totalPods: number
  estimatedDays: number
}

/**
 * 計算結果から合計ポッド消費数と目安日数を導出する。
 * `total_pods` が欠けている旧 D1 保存結果でも `quests` から安全に算出する。
 */
export const resolveResultPodSummary = (
  result: {
    total_pods?: number
    total_ap: number
    quests?: readonly { id: string; area: string; lap: number }[]
  },
  podFreeQuestIds?: ReadonlySet<string>,
): ResultPodSummary => {
  const totalPods =
    typeof result.total_pods === 'number' && Number.isFinite(result.total_pods) && result.total_pods >= 0
      ? result.total_pods
      : computeTotalPods(result.quests ?? [], podFreeQuestIds)
  const { days } = timeToGoal({ ap: Math.max(0, result.total_ap), pods: totalPods })
  return { totalPods, estimatedDays: days }
}
