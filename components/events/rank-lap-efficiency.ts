import { isLowKanni } from '../quests/QuestEfficiencyList'
import { computeEffectiveAp } from '../../lib/solver'
import { computeQuestEfficiency, type QuestEfficiencyOptions } from '../../lib/quest-efficiency'
import { questConsumesPod } from '../../lib/quest-consumes-pod'
import type { Drops } from '../../lib/get-drops'
import type { LapSupply } from '../../lib/event-plan'

export const BOX_LAP_COUNT = 2
export const TOP_COUNT = 3

/** 箱の周回の候補1件。`supply` は交換所の分を含み、`afterShop` は交換所の分を除いた供給（足した分があるときだけ）。 */
export type BoxLapCandidate = { id: string; supply: LapSupply; afterShop?: LapSupply }

// drops の短縮 ID のクエストと混ざらない questId。
const lapQuestId = (id: string) => `box-lap:${id}`
const afterShopQuestId = (id: string) => `box-lap-after-shop:${id}`

/**
 * 箱の周回の上位2件の点と、`/quests` と同じ式の他のクエスト上位3件（ポッドを使うクエストを除く）、
 * ポッドを使うクエストの最上位1件を求める。AP 効率・報酬加算なしで固定。
 */
export const rankLapEfficiency = (
  drops: Drops,
  candidates: readonly BoxLapCandidate[],
  options: Pick<
    QuestEfficiencyOptions,
    'possession' | 'goals' | 'activeCampaigns' | 'purpose' | 'includeSkillStones' | 'includePieces' | 'stockBuffer'
  >,
  showLowKanni: boolean,
) => {
  const shortByAtlas = new Map(drops.items.flatMap((i) => (i.atlasId != null ? [[i.atlasId, i.id] as const] : [])))
  const toExtraQuest = (questId: string, supply: LapSupply) => ({
    questId,
    ap: supply.ap,
    dropRates: [...supply.perRun].flatMap(([atlasId, dropRate]) => {
      const itemId = shortByAtlas.get(atlasId)
      return itemId != null ? [{ itemId, dropRate }] : []
    }),
  })
  const effList = computeQuestEfficiency(drops, {
    ...options,
    denominator: 'ap',
    includeQp: false,
    includeBond: false,
    includeExp: false,
    extraQuests: candidates.flatMap((c) => [
      toExtraQuest(lapQuestId(c.id), c.supply),
      ...(c.afterShop ? [toExtraQuest(afterShopQuestId(c.id), c.afterShop)] : []),
    ]),
  })
  const scoreById = new Map(effList.map((e) => [e.questId, e.score]))
  const box = candidates.map((c) => {
    const score = scoreById.get(lapQuestId(c.id)) ?? 0
    const after = c.afterShop ? (scoreById.get(afterShopQuestId(c.id)) ?? 0) : score
    // 点の付かない品目（QP・足りている素材）だけを買った行などは、表示（小数2桁）が変わらないので出さない。
    return { id: c.id, score, afterShopScore: after.toFixed(2) !== score.toFixed(2) ? after : undefined }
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
    // sort は安定なので、同点は渡された順。
    box: box.sort((a, b) => b.score - a.score).slice(0, BOX_LAP_COUNT),
    top: rows.filter((r) => !questConsumesPod(r.quest.area)).slice(0, TOP_COUNT),
    pod: rows.find((r) => questConsumesPod(r.quest.area) && (showLowKanni || !isLowKanni(r.quest.area, r.quest.name))),
  }
}

export type LapQuestRow = NonNullable<ReturnType<typeof rankLapEfficiency>['pod']>
