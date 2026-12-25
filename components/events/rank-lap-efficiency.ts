import { isLowKanni } from '../quests/QuestEfficiencyList'
import { computeEffectiveAp } from '../../lib/solver'
import { computeQuestEfficiency, type QuestEfficiencyOptions } from '../../lib/quest-efficiency'
import { questConsumesPod } from '../../lib/quest-consumes-pod'
import type { Drops } from '../../lib/get-drops'
import type { LapSupply } from '../../lib/event-plan'

export const BOX_LAP_ID = 'event-box-lap'
export const TOP_COUNT = 3

/**
 * 箱の周回1周の点と、`/quests` と同じ式の他のクエスト上位3件（ポッドを使うクエストを除く）、
 * ポッドを使うクエストの最上位1件を求める。AP 効率・報酬加算なしで固定。
 */
export const rankLapEfficiency = (
  drops: Drops,
  supply: LapSupply | null,
  options: Pick<
    QuestEfficiencyOptions,
    'possession' | 'goals' | 'activeCampaigns' | 'purpose' | 'includeSkillStones' | 'includePieces' | 'stockBuffer'
  >,
  showLowKanni: boolean,
) => {
  const shortByAtlas = new Map(drops.items.flatMap((i) => (i.atlasId != null ? [[i.atlasId, i.id] as const] : [])))
  const dropRates = [...(supply?.perRun ?? [])].flatMap(([atlasId, dropRate]) => {
    const itemId = shortByAtlas.get(atlasId)
    return itemId != null ? [{ itemId, dropRate }] : []
  })
  const effList = computeQuestEfficiency(drops, {
    ...options,
    denominator: 'ap',
    includeQp: false,
    includeBond: false,
    includeExp: false,
    extraQuests: supply ? [{ questId: BOX_LAP_ID, ap: supply.ap, dropRates }] : [],
  })
  const campaigns = options.activeCampaigns ?? []
  const questById = new Map(drops.quests.map((q) => [q.id, q]))
  const rows = effList.flatMap((e) => {
    const quest = questById.get(e.questId)
    if (!quest || e.score <= 0) return []
    const effAp = campaigns.length > 0 ? computeEffectiveAp(quest.ap, quest.id, campaigns) : quest.ap
    return [{ ...e, quest, effAp }]
  })
  return {
    boxScore: effList.find((e) => e.questId === BOX_LAP_ID)?.score ?? 0,
    top: rows.filter((r) => !questConsumesPod(r.quest.area)).slice(0, TOP_COUNT),
    pod: rows.find((r) => questConsumesPod(r.quest.area) && (showLowKanni || !isLowKanni(r.quest.area, r.quest.name))),
  }
}

export type LapQuestRow = NonNullable<ReturnType<typeof rankLapEfficiency>['pod']>
