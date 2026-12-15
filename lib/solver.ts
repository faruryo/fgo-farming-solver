import solver from 'javascript-lp-solver'
import { Drops } from './get-drops'
import { Result, BothResult, Params, SolveOptions } from '../interfaces/api'
import { Campaign, DropRate, Quest } from '../interfaces/fgodrop'

/**
 * Compute the campaign-adjusted AP for a quest, given the set of campaigns
 * currently considered active. Returns the original AP if no campaign applies.
 *
 * Value scale (confirmed via Atlas Academy historical data):
 *   - multiplication: effective = original × value / 1000
 *     (50%DOWN→value=500, 75%DOWN→value=250, 66%DOWN→value=334)
 *   - fixedValue: effective = value (e.g. value=0 for "AP 0" events)
 *   - addition / none / unknown: ignored (use original AP)
 *
 * When multiple campaigns target the same quest, the smallest resulting
 * AP wins (most player-favorable). This matches user expectations when
 * overlapping events are running.
 */
export const computeEffectiveAp = (
  originalAp: number,
  questId: string,
  activeCampaigns: Campaign[]
): number => {
  let effective = originalAp
  for (const c of activeCampaigns) {
    if (!c.questIds.includes(questId)) continue
    let candidate: number | null = null
    if (c.calcType === 'multiplication') {
      candidate = Math.max(0, Math.round(originalAp * c.value / 1000))
    } else if (c.calcType === 'fixedValue') {
      candidate = Math.max(0, c.value)
    }
    if (candidate != null && candidate < effective) {
      effective = candidate
    }
  }
  return effective
}

/** Filter campaigns to those active at the given Unix-second timestamp. */
export const filterActiveCampaigns = (
  campaigns: Campaign[],
  nowSec: number
): Campaign[] =>
  campaigns.filter(c => c.validFrom <= nowSec && nowSec <= c.validTo)

type PreparedSolveIndex = {
  dropRatesByQuest: Map<string, DropRate[]>
  aggregatedDropRates: DropRate[]
  constraints: Map<string, number>
  skippedItems: string[]
  effectiveApByQuest: Map<string, number>
  relevantQuests: Quest[]
  variableTemplates: Map<string, Record<string, number>>
}

const indexDropRates = (
  dropRates: DropRate[]
): { dropRatesByQuest: Map<string, DropRate[]>; aggregatedDropRates: DropRate[] } => {
  const dropRatesByQuest = new Map<string, DropRate[]>()
  const aggregatedDropRates: DropRate[] = []
  const byQuestAndItem = new Map<string, Map<string, DropRate>>()

  for (const dr of dropRates) {
    if (!Number.isFinite(dr.drop_rate) || dr.drop_rate <= 0) continue

    let itemMap = byQuestAndItem.get(dr.quest_id)
    if (!itemMap) {
      itemMap = new Map<string, DropRate>()
      byQuestAndItem.set(dr.quest_id, itemMap)
    }

    const existing = itemMap.get(dr.item_id)
    if (existing) {
      existing.drop_rate += dr.drop_rate
      continue
    }

    const entry: DropRate = {
      quest_id: dr.quest_id,
      item_id: dr.item_id,
      drop_rate: dr.drop_rate,
    }
    itemMap.set(dr.item_id, entry)
    aggregatedDropRates.push(entry)

    let list = dropRatesByQuest.get(dr.quest_id)
    if (!list) {
      list = []
      dropRatesByQuest.set(dr.quest_id, list)
    }
    list.push(entry)
  }

  return { dropRatesByQuest, aggregatedDropRates }
}

const campaignCandidateAp = (
  originalAp: number,
  campaign: Campaign
): number | null => {
  if (campaign.calcType === 'multiplication') {
    return Math.max(0, Math.round((originalAp * campaign.value) / 1000))
  }
  if (campaign.calcType === 'fixedValue') {
    return Math.max(0, campaign.value)
  }
  return null
}

const computeEffectiveApMap = (
  availableQuests: Quest[],
  activeCampaigns: Campaign[]
): Map<string, number> => {
  const effectiveApByQuest = new Map<string, number>()
  const originalApByQuest = new Map<string, number>()
  for (const q of availableQuests) {
    effectiveApByQuest.set(q.id, q.ap)
    originalApByQuest.set(q.id, q.ap)
  }
  for (const c of activeCampaigns) {
    if (c.calcType !== 'multiplication' && c.calcType !== 'fixedValue') continue
    for (const questId of c.questIds) {
      const originalAp = originalApByQuest.get(questId)
      if (originalAp === undefined) continue
      const candidate = campaignCandidateAp(originalAp, c)
      const current = effectiveApByQuest.get(questId)
      if (candidate !== null && current !== undefined && candidate < current) {
        effectiveApByQuest.set(questId, candidate)
      }
    }
  }
  return effectiveApByQuest
}

/**
 * Collect items that have a positive drop rate (drop_rate > 0) in at least one
 * of `availableQuests`, and partition positive requested items into LP
 * `constraints` vs `skippedItems`.
 */
export const partitionRequestedItems = (
  targetItems: Record<string, number>,
  availableQuests: Quest[],
  dropRatesByQuest: Map<string, DropRate[]>
): { constraints: Map<string, number>; skippedItems: string[] } => {
  const droppableItems = new Set<string>()
  for (const quest of availableQuests) {
    const questDrops = dropRatesByQuest.get(quest.id)
    if (!questDrops) continue
    for (const dr of questDrops) {
      if (dr.drop_rate > 0) {
        droppableItems.add(dr.item_id)
      }
    }
  }
  const constraints = new Map<string, number>()
  const skippedItems: string[] = []
  for (const [itemId, count] of Object.entries(targetItems)) {
    if (count > 0) {
      if (droppableItems.has(itemId)) {
        constraints.set(itemId, count)
      } else {
        skippedItems.push(itemId)
      }
    }
  }
  return { constraints, skippedItems }
}

const buildRelevantVariables = (
  availableQuests: Quest[],
  effectiveApByQuest: Map<string, number>,
  dropRatesByQuest: Map<string, DropRate[]>,
  constraints: Map<string, number>
) => {
  const relevantQuests: Quest[] = []
  const variableTemplates = new Map<string, Record<string, number>>()
  for (const quest of availableQuests) {
    const questDrops = dropRatesByQuest.get(quest.id)
    if (!questDrops) continue
    const itemDrops = new Map<string, number>()
    for (const dr of questDrops) {
      if (dr.drop_rate > 0 && constraints.has(dr.item_id)) {
        itemDrops.set(dr.item_id, dr.drop_rate)
      }
    }
    if (itemDrops.size === 0) continue
    const effAp = effectiveApByQuest.get(quest.id) ?? quest.ap
    const variable: Record<string, number> = {
      totalRuns: 1,
      totalAp: effAp,
      ...Object.fromEntries(itemDrops),
    }
    relevantQuests.push(quest)
    variableTemplates.set(quest.id, variable)
  }
  return { relevantQuests, variableTemplates }
}

const prepareSolveIndex = (
  drops: Drops,
  params: Params,
  applyCampaigns: boolean,
  nowSec: number
): PreparedSolveIndex => {
  const activeCampaigns = applyCampaigns
    ? filterActiveCampaigns(drops.campaigns ?? [], nowSec)
    : []
  const { dropRatesByQuest, aggregatedDropRates } = indexDropRates(drops.drop_rates)
  const allowedQuestSet = new Set(params.quests)
  const availableQuests = drops.quests.filter((q) => allowedQuestSet.has(q.id))
  const { constraints, skippedItems } = partitionRequestedItems(
    params.items,
    availableQuests,
    dropRatesByQuest
  )
  const effectiveApByQuest = computeEffectiveApMap(availableQuests, activeCampaigns)
  const { relevantQuests, variableTemplates } = buildRelevantVariables(
    availableQuests,
    effectiveApByQuest,
    dropRatesByQuest,
    constraints
  )
  return {
    dropRatesByQuest,
    aggregatedDropRates,
    constraints,
    skippedItems,
    effectiveApByQuest,
    relevantQuests,
    variableTemplates,
  }
}

const buildModel = (objective: string, prepared: PreparedSolveIndex): solver.Model => {
  const constraints: Record<string, { min: number }> = Object.fromEntries(
    Array.from(prepared.constraints, ([itemId, min]) => [itemId, { min }])
  )
  const variables: Record<string, Record<string, number>> = Object.fromEntries(
    Array.from(prepared.variableTemplates, ([questId, template]) => [
      questId,
      { ...template },
    ])
  )
  return {
    optimize: objective === 'lap' ? 'totalRuns' : 'totalAp',
    opType: 'min',
    constraints,
    variables,
    ints: {},
  }
}

const accumulateActualCounts = (
  resultQuests: Result['quests'],
  dropRatesByQuest: Map<string, DropRate[]>
): Map<string, number> => {
  const actualCounts = new Map<string, number>()
  for (const rq of resultQuests) {
    const questDrops = dropRatesByQuest.get(rq.id)
    if (!questDrops) continue
    for (const dr of questDrops) {
      actualCounts.set(
        dr.item_id,
        (actualCounts.get(dr.item_id) ?? 0) + dr.drop_rate * rq.lap
      )
    }
  }
  return actualCounts
}

const buildResultDropRates = (
  dropRates: DropRate[],
  resultQuests: Result['quests'],
  resultItems: Result['items']
): Result['drop_rates'] => {
  const resultQuestNameById = new Map<string, string>()
  for (const rq of resultQuests) {
    if (!resultQuestNameById.has(rq.id)) {
      resultQuestNameById.set(rq.id, rq.name)
    }
  }
  const resultItemNameById = new Map<string, string>()
  for (const ri of resultItems) {
    if (!resultItemNameById.has(ri.id)) {
      resultItemNameById.set(ri.id, ri.name)
    }
  }
  const resultDropRates: Result['drop_rates'] = []
  for (const dr of dropRates) {
    const questName = resultQuestNameById.get(dr.quest_id)
    if (questName === undefined) continue
    const itemName = resultItemNameById.get(dr.item_id)
    if (itemName === undefined) continue
    resultDropRates.push({
      quest_id: dr.quest_id,
      quest_name: questName || '',
      item_id: dr.item_id,
      item_name: itemName || '',
      drop_rate: dr.drop_rate,
    })
  }
  return resultDropRates
}

const solvePrepared = (
  drops: Drops,
  params: Params,
  prepared: PreparedSolveIndex
): Result => {
  const solveResult = solver.Solve(buildModel(params.objective, prepared))

  if (!solveResult.feasible) {
    return {
      params,
      quests: [],
      items: [],
      drop_rates: [],
      total_lap: 0,
      total_ap: 0,
      skipped_items: [...prepared.skippedItems],
    }
  }

  // Ceil each quest's lap count — LP gives continuous solution, we need integers
  const resultQuests = prepared.relevantQuests
    .filter((q) => typeof solveResult[q.id] === 'number' && (solveResult[q.id] as number) > 0)
    .map((q) => ({
      id: q.id,
      section: q.section,
      area: q.area,
      name: q.name,
      ap: prepared.effectiveApByQuest.get(q.id) ?? q.ap,
      lap: Math.ceil(Number(solveResult[q.id] || 0)),
    }))

  // Recalculate item counts based on ceiled laps, then round to nearest integer
  const actualCounts = accumulateActualCounts(resultQuests, prepared.dropRatesByQuest)
  const targetItemsMap = new Map(Object.entries(params.items))
  const skippedSet = new Set(prepared.skippedItems)
  const resultItems = drops.items
    .filter((item) => (targetItemsMap.get(item.id) ?? 0) > 0 && !skippedSet.has(item.id))
    .map((item) => ({
      id: item.id,
      category: item.category,
      name: item.name,
      count: Math.round(actualCounts.get(item.id) ?? 0),
    }))

  const resultDropRates = buildResultDropRates(
    prepared.aggregatedDropRates,
    resultQuests,
    resultItems
  )

  const total_lap = resultQuests.reduce((acc, q) => acc + q.lap, 0)
  const total_ap = resultQuests.reduce(
    (acc, q) => acc + q.lap * (prepared.effectiveApByQuest.get(q.id) ?? 0),
    0
  )

  return {
    params,
    quests: resultQuests,
    items: resultItems,
    drop_rates: resultDropRates,
    total_lap,
    total_ap,
    skipped_items: [...prepared.skippedItems],
  }
}

export const solve = (
  drops: Drops,
  params: Params,
  options: SolveOptions = {}
): Result => {
  const { applyCampaigns = false, nowSec = Math.floor(Date.now() / 1000) } = options
  const prepared = prepareSolveIndex(drops, params, applyCampaigns, nowSec)
  return solvePrepared(drops, params, prepared)
}

export const solveBoth = (
  drops: Drops,
  params: Params,
  options: SolveOptions = {}
): BothResult => {
  const { applyCampaigns = false, nowSec = Math.floor(Date.now() / 1000) } = options
  const prepared = prepareSolveIndex(drops, params, applyCampaigns, nowSec)
  return {
    ap: solvePrepared(drops, { ...params, objective: 'ap' }, prepared),
    lap: solvePrepared(drops, { ...params, objective: 'lap' }, prepared),
  }
}
