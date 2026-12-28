import { questConsumesPod } from '../quest-consumes-pod'

export type TeapotDemand = {
  questId: string
  area: string
  effectiveAp: number
  /** 入力エラーで見積もれない騎は null。集計から除く。 */
  runsWithoutTeapot: number | null
}

/** 1個あたり確実に1周短縮できるティーポットの最大使用数。 */
export const maxUsefulTeapotRuns = (runsWithoutTeapot: number): number =>
  runsWithoutTeapot > 0 ? Math.floor(runsWithoutTeapot / 2) : 0

type QuestTeapotDemand = {
  questId: string
  consumesPod: boolean
  effectiveAp: number
  runsWithoutTeapot: number
}

const compareTeapotPriority = (a: QuestTeapotDemand, b: QuestTeapotDemand): number => {
  if (a.consumesPod !== b.consumesPod) return a.consumesPod ? -1 : 1
  if (a.effectiveAp !== b.effectiveAp) return b.effectiveAp - a.effectiveAp
  if (a.questId < b.questId) return -1
  if (a.questId > b.questId) return 1
  return 0
}

/**
 * ティーポット所持数を全クエストで分け合う。
 * 同じクエストの騎は最大周回数で1つにまとめ、到達日数のボトルネックになりやすい
 * ストームポッド消費クエストかつ実効APが大きいクエストから順に割り当てる。
 */
export const allocateTeapotRuns = (
  demands: readonly TeapotDemand[],
  teapotStock: number | null,
): Map<string, number> => {
  const allocated = new Map<string, number>()
  if (!teapotStock || teapotStock <= 0) return allocated
  const byQuest = new Map<string, QuestTeapotDemand>()
  for (const demand of demands) {
    if (demand.runsWithoutTeapot === null || demand.runsWithoutTeapot <= 0) continue
    const current = byQuest.get(demand.questId)
    byQuest.set(demand.questId, {
      questId: demand.questId,
      consumesPod: questConsumesPod(demand.area),
      effectiveAp: demand.effectiveAp,
      runsWithoutTeapot: Math.max(current?.runsWithoutTeapot ?? 0, demand.runsWithoutTeapot),
    })
  }
  let remainingStock = Math.floor(teapotStock)
  for (const quest of [...byQuest.values()].sort(compareTeapotPriority)) {
    const used = Math.min(remainingStock, maxUsefulTeapotRuns(quest.runsWithoutTeapot))
    allocated.set(quest.questId, used)
    remainingStock -= used
  }
  return allocated
}
