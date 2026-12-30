import solver from 'javascript-lp-solver'
import { Drops } from './get-drops'
import { Result, BothResult, Params, SolveOptions } from '../interfaces/api'
import { Campaign, DropRate, Quest } from '../interfaces/fgodrop'
import {
  computeTotalPods,
  normalizeMaxPods,
  questPodCost,
} from './farming/storm-pod'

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
  maxPods?: number
  podFreeQuestIds?: ReadonlySet<string>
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

/** Upper bound on a single requested item count to keep LP solutions and lap counts within safe integers. */
export const MAX_ITEM_COUNT = 1_000_000

/**
 * Collect items that have a positive drop rate (drop_rate > 0) in at least one
 * of `availableQuests`, and partition positive requested items into LP
 * `constraints` vs `skippedItems`.
 * Non-finite or non-positive counts are ignored, and counts above `MAX_ITEM_COUNT`
 * are clamped to `MAX_ITEM_COUNT`.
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
  for (const [itemId, rawCount] of Object.entries(targetItems)) {
    if (!Number.isFinite(rawCount) || rawCount <= 0) continue
    const count = Math.min(rawCount, MAX_ITEM_COUNT)
    if (droppableItems.has(itemId)) {
      constraints.set(itemId, count)
    } else {
      skippedItems.push(itemId)
    }
  }
  return { constraints, skippedItems }
}

const buildRelevantVariables = (
  availableQuests: Quest[],
  effectiveApByQuest: Map<string, number>,
  dropRatesByQuest: Map<string, DropRate[]>,
  constraints: Map<string, number>,
  podFreeQuestIds?: ReadonlySet<string>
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
    const podCost = questPodCost(quest, podFreeQuestIds)
    const variable: Record<string, number> = {
      totalRuns: 1,
      totalAp: effAp,
      ...(podCost > 0 ? { totalPods: podCost } : {}),
      ...Object.fromEntries(itemDrops),
    }
    relevantQuests.push(quest)
    variableTemplates.set(quest.id, variable)
  }
  return { relevantQuests, variableTemplates }
}

type PreparedSolveOptions = {
  applyCampaigns: boolean
  nowSec: number
  podFreeQuestIds?: ReadonlySet<string>
}

const prepareSolveIndex = (
  drops: Drops,
  params: Params,
  options: PreparedSolveOptions
): PreparedSolveIndex => {
  const { applyCampaigns, nowSec, podFreeQuestIds } = options
  const maxPods = normalizeMaxPods(params.maxPods)
  const activeCampaigns = applyCampaigns
    ? filterActiveCampaigns(drops.campaigns ?? [], nowSec)
    : []
  const { dropRatesByQuest, aggregatedDropRates } = indexDropRates(drops.drop_rates)
  const allowedQuestSet = new Set(params.quests)
  const availableQuests = drops.quests.filter(
    (q) =>
      allowedQuestSet.has(q.id) &&
      !(maxPods === 0 && questPodCost(q, podFreeQuestIds) > 0)
  )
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
    constraints,
    podFreeQuestIds
  )
  return {
    dropRatesByQuest,
    aggregatedDropRates,
    constraints,
    skippedItems,
    effectiveApByQuest,
    relevantQuests,
    variableTemplates,
    maxPods,
    podFreeQuestIds,
  }
}

export const LP_EPSILON = 1e-9

/**
 * Pure conversion from continuous LP solution values to integer lap counts.
 * Ignores quest variables at or below `LP_EPSILON` (floating-point dust) before
 * applying `Math.ceil`.
 */
export const roundLpQuests = (
  relevantQuests: Quest[],
  solveResult: Record<string, unknown>,
  effectiveApByQuest: Map<string, number>
): Result['quests'] =>
  relevantQuests
    .filter((q) => {
      const value = solveResult[q.id]
      return typeof value === 'number' && value > LP_EPSILON
    })
    .map((q) => ({
      id: q.id,
      section: q.section,
      area: q.area,
      name: q.name,
      ap: effectiveApByQuest.get(q.id) ?? q.ap,
      lap: Math.ceil(Number(solveResult[q.id] || 0)),
    }))

const TIE_BREAK_BASE_EPSILON = 1e-6
const TIE_BREAK_MAX_SECONDARY_WEIGHT = 1e-4

/**
 * Pure, deterministic tie-break epsilon selection for lexicographic LP objectives.
 * - In `lap` mode: minimize `totalRuns + eps * totalAp`.
 * - In `ap` mode: minimize `totalAp + eps * totalRuns`.
 * Chosen small enough that the secondary term never overrides a strictly better
 * primary objective, while staying above `javascript-lp-solver`'s 1e-8 pivot precision.
 */
export const computeTieBreakEpsilon = (
  objective: string,
  relevantQuests: Pick<Quest, 'id' | 'ap'>[],
  effectiveApByQuest: Map<string, number>
): number => {
  if (objective === 'lap') {
    let maxAp = 1
    for (const q of relevantQuests) {
      const ap = effectiveApByQuest.get(q.id) ?? q.ap
      if (ap > maxAp) maxAp = ap
    }
    return Math.min(TIE_BREAK_BASE_EPSILON, TIE_BREAK_MAX_SECONDARY_WEIGHT / maxAp)
  }

  let minPositiveAp = Number.POSITIVE_INFINITY
  for (const q of relevantQuests) {
    const ap = effectiveApByQuest.get(q.id) ?? q.ap
    if (ap > 0 && ap < minPositiveAp) minPositiveAp = ap
  }
  if (!Number.isFinite(minPositiveAp)) {
    return TIE_BREAK_BASE_EPSILON
  }
  return Math.min(TIE_BREAK_BASE_EPSILON, minPositiveAp * TIE_BREAK_BASE_EPSILON)
}

const compareQuestIds = (a: string, b: string): number => {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

const canDecrementQuestLaps = (
  lapsToRemove: number,
  relevantDrops: DropRate[],
  constraints: Map<string, number>,
  totals: Map<string, number>
): boolean => {
  if (!Number.isSafeInteger(lapsToRemove) || lapsToRemove <= 0) return false
  for (const dr of relevantDrops) {
    if (!Number.isFinite(dr.drop_rate) || dr.drop_rate <= 0) continue
    const target = constraints.get(dr.item_id)
    if (target === undefined) continue
    const remaining = (totals.get(dr.item_id) ?? 0) - dr.drop_rate * lapsToRemove
    if (!Number.isFinite(remaining) || remaining < target - LP_EPSILON) {
      return false
    }
  }
  return true
}

const canDecrementQuestLap = (
  relevantDrops: DropRate[],
  constraints: Map<string, number>,
  totals: Map<string, number>
): boolean => canDecrementQuestLaps(1, relevantDrops, constraints, totals)

const buildPruningState = (
  working: Result['quests'],
  constraints: Map<string, number>,
  dropRatesByQuest: Map<string, DropRate[]>
): { constrainedDropsByQuest: Map<string, DropRate[]>; totals: Map<string, number> } => {
  const constrainedDropsByQuest = new Map<string, DropRate[]>()
  const totals = new Map<string, number>()

  for (const q of working) {
    if (!Number.isFinite(q.lap) || q.lap <= 0) continue
    const questDrops = dropRatesByQuest.get(q.id)
    if (!questDrops) continue
    const relevant: DropRate[] = []
    for (const dr of questDrops) {
      if (Number.isFinite(dr.drop_rate) && dr.drop_rate > 0 && constraints.has(dr.item_id)) {
        relevant.push(dr)
        totals.set(dr.item_id, (totals.get(dr.item_id) ?? 0) + dr.drop_rate * q.lap)
      }
    }
    constrainedDropsByQuest.set(q.id, relevant)
  }

  return { constrainedDropsByQuest, totals }
}

export type PruneRedundantLapsOptions = {
  prioritizePodQuests?: boolean
  podFreeQuestIds?: ReadonlySet<string>
}

const comparePruningPriority = (
  a: Result['quests'][number],
  b: Result['quests'][number],
  podCostByQuest?: Map<string, number>
): number => {
  if (podCostByQuest) {
    const podA = podCostByQuest.get(a.id) ?? 0
    const podB = podCostByQuest.get(b.id) ?? 0
    if (podB !== podA) return podB - podA
  }
  if (b.ap !== a.ap) return b.ap - a.ap
  return compareQuestIds(a.id, b.id)
}

const computeItemRemovableLaps = (
  dr: DropRate,
  target: number,
  totals: Map<string, number>
): number => {
  if (!Number.isFinite(target)) return 0
  const total = totals.get(dr.item_id) ?? 0
  if (!Number.isFinite(total)) return 0
  const slack = total - (target - LP_EPSILON)
  if (slack < 0) return 0
  const maxForItem = Math.floor(slack / dr.drop_rate)
  return Number.isSafeInteger(maxForItem) && maxForItem > 0 ? maxForItem : 0
}

const computeRemovableLaps = (
  lap: number,
  relevantDrops: DropRate[],
  constraints: Map<string, number>,
  totals: Map<string, number>
): number => {
  if (!Number.isSafeInteger(lap) || lap <= 0) return 0
  let removable = lap
  for (const dr of relevantDrops) {
    if (!Number.isFinite(dr.drop_rate) || dr.drop_rate <= 0) continue
    const target = constraints.get(dr.item_id)
    if (target === undefined) continue
    const maxForItem = computeItemRemovableLaps(dr, target, totals)
    if (maxForItem < removable) removable = maxForItem
    if (removable <= 0) break
  }
  if (removable > 0 && !canDecrementQuestLaps(removable, relevantDrops, constraints, totals)) {
    removable -= 1
  } else if (
    removable < lap &&
    canDecrementQuestLaps(removable + 1, relevantDrops, constraints, totals)
  ) {
    removable += 1
  }
  return removable > 0 ? removable : 0
}

const isBetterLapPruneCandidate = (
  q: Result['quests'][number],
  removable: number,
  best: Result['quests'][number] | null,
  bestRemovable: number,
  podCostByQuest?: Map<string, number>
): boolean => {
  if (best === null) return true
  if (podCostByQuest) {
    const podQ = podCostByQuest.get(q.id) ?? 0
    const podBest = podCostByQuest.get(best.id) ?? 0
    if (podQ !== podBest) return podQ > podBest
  }
  if (removable !== bestRemovable) return removable > bestRemovable
  if (q.ap !== best.ap) return q.ap > best.ap
  return compareQuestIds(q.id, best.id) < 0
}

const pickNextLapPruneCandidate = (
  working: Result['quests'],
  constrainedDropsByQuest: Map<string, DropRate[]>,
  constraints: Map<string, number>,
  totals: Map<string, number>,
  podCostByQuest?: Map<string, number>
): { quest: Result['quests'][number]; removable: number } | null => {
  let best: Result['quests'][number] | null = null
  let bestRemovable = 0
  for (const q of working) {
    if (!Number.isSafeInteger(q.lap) || q.lap <= 0) continue
    const relevant = constrainedDropsByQuest.get(q.id) ?? []
    const removable = computeRemovableLaps(q.lap, relevant, constraints, totals)
    if (removable <= 0) continue
    if (isBetterLapPruneCandidate(q, removable, best, bestRemovable, podCostByQuest)) {
      best = q
      bestRemovable = removable
    }
  }
  return best ? { quest: best, removable: bestRemovable } : null
}

const decrementQuestTotals = (
  relevant: DropRate[],
  totals: Map<string, number>,
  lapsToRemove: number = 1
): void => {
  for (const dr of relevant) {
    totals.set(dr.item_id, (totals.get(dr.item_id) ?? 0) - dr.drop_rate * lapsToRemove)
  }
}

/**
 * Pure, deterministic greedy lap pruning after `Math.ceil` rounding.
 * Analytically computes removable laps per quest whenever removing those laps
 * preserves `sum(drop_rate * lap) >= target - LP_EPSILON` for every constrained item.
 * When `options.prioritizePodQuests` is true, pod-consuming quests are shed before
 * non-pod quests. Within each group:
 * - In `ap` mode (default): orders candidate decrements by highest effective AP first,
 *   breaking ties deterministically by ascending quest ID.
 * - In `lap` mode: prioritizes decrements that maximize removable laps, breaking ties
 *   by highest effective AP and then ascending quest ID.
 * Quests whose lap count reaches 0 are dropped.
 */
export const pruneRedundantLaps = (
  quests: Result['quests'],
  constraints: Map<string, number>,
  dropRatesByQuest: Map<string, DropRate[]>,
  objective: string = 'ap',
  options?: PruneRedundantLapsOptions
): Result['quests'] => {
  if (quests.length === 0) return []

  const working = quests.map((q) => ({ ...q }))
  const { constrainedDropsByQuest, totals } = buildPruningState(
    working,
    constraints,
    dropRatesByQuest
  )

  const podCostByQuest = options?.prioritizePodQuests
    ? new Map(working.map((q) => [q.id, questPodCost(q, options.podFreeQuestIds)]))
    : undefined

  if (objective === 'lap') {
    const maxIterations = working.length * 2
    let iterations = 0
    let next = pickNextLapPruneCandidate(
      working,
      constrainedDropsByQuest,
      constraints,
      totals,
      podCostByQuest
    )
    while (next !== null && iterations < maxIterations) {
      next.quest.lap -= next.removable
      decrementQuestTotals(constrainedDropsByQuest.get(next.quest.id) ?? [], totals, next.removable)
      iterations += 1
      next = pickNextLapPruneCandidate(
        working,
        constrainedDropsByQuest,
        constraints,
        totals,
        podCostByQuest
      )
    }
    return working.filter((q) => q.lap > 0)
  }

  const priorityOrder = [...working].sort((a, b) =>
    comparePruningPriority(a, b, podCostByQuest)
  )

  for (const q of priorityOrder) {
    if (!Number.isSafeInteger(q.lap) || q.lap <= 0) continue
    const relevant = constrainedDropsByQuest.get(q.id) ?? []
    const maxDecrement = computeRemovableLaps(q.lap, relevant, constraints, totals)
    if (maxDecrement > 0) {
      q.lap -= maxDecrement
      decrementQuestTotals(relevant, totals, maxDecrement)
    }
    if (q.lap > 0 && canDecrementQuestLap(relevant, constraints, totals)) {
      q.lap -= 1
      decrementQuestTotals(relevant, totals, 1)
    }
  }

  return working.filter((q) => q.lap > 0)
}

const getQuestItemDropRate = (
  questId: string,
  itemId: string,
  dropRatesByQuest: Map<string, DropRate[]>
): number => {
  const questDrops = dropRatesByQuest.get(questId)
  if (!questDrops) return 0
  const found = questDrops.find((dr) => dr.item_id === itemId)
  return found ? found.drop_rate : 0
}

/**
 * For single-item `lap` solves, multiple quests with different continuous drop rates
 * can round to the exact same minimum integer lap count (e.g. target=1 with r=2.4 vs r=1.1).
 * Selects the quest achieving `minLap` with the lowest effective AP, breaking ties
 * deterministically by highest drop rate and then ascending quest ID.
 */
export const selectBestSingleItemLapQuest = (
  itemId: string,
  target: number,
  minLap: number,
  relevantQuests: Quest[],
  effectiveApByQuest: Map<string, number>,
  dropRatesByQuest: Map<string, DropRate[]>
): Result['quests'][number] | null => {
  let bestQuest: Quest | null = null
  let bestAp = Number.POSITIVE_INFINITY
  let bestRate = -1

  for (const q of relevantQuests) {
    const rate = getQuestItemDropRate(q.id, itemId, dropRatesByQuest)
    if (rate <= 0 || rate * minLap < target - LP_EPSILON) continue
    const effAp = effectiveApByQuest.get(q.id) ?? q.ap
    const isBetter =
      effAp < bestAp ||
      (effAp === bestAp && rate > bestRate) ||
      (effAp === bestAp && rate === bestRate && bestQuest !== null && q.id < bestQuest.id)
    if (isBetter) {
      bestQuest = q
      bestAp = effAp
      bestRate = rate
    }
  }

  if (!bestQuest) return null
  return {
    id: bestQuest.id,
    section: bestQuest.section,
    area: bestQuest.area,
    name: bestQuest.name,
    ap: bestAp,
    lap: minLap,
  }
}

type SingleItemPodOptions = {
  maxPods?: number
  podFreeQuestIds?: ReadonlySet<string>
}

const isBetterSingleItemApCandidate = (
  cand: { totalAp: number; lap: number; rate: number; id: string },
  best: { totalAp: number; lap: number; rate: number; id: string } | null
): boolean => {
  if (best === null) return true
  if (cand.totalAp !== best.totalAp) return cand.totalAp < best.totalAp
  if (cand.lap !== best.lap) return cand.lap < best.lap
  if (cand.rate !== best.rate) return cand.rate > best.rate
  return compareQuestIds(cand.id, best.id) < 0
}

/**
 * Exact integer single-item quest selection for `ap` mode.
 * Computes exact integer lap counts `Math.ceil((target - LP_EPSILON) / r)` and
 * total AP `lap * effAp` for every eligible quest with positive drop rate `r`,
 * respecting `maxPods` when set. Picks lowest `totalAp`, breaking ties by
 * lowest `lap`, highest `drop_rate`, and ascending quest ID.
 */
export const selectBestSingleItemApQuest = (
  itemId: string,
  target: number,
  relevantQuests: Quest[],
  effectiveApByQuest: Map<string, number>,
  dropRatesByQuest: Map<string, DropRate[]>,
  podOptions?: SingleItemPodOptions
): Result['quests'][number] | null => {
  const maxPods = podOptions?.maxPods
  const podFreeQuestIds = podOptions?.podFreeQuestIds
  let bestQuest: Quest | null = null
  let bestMeta: { totalAp: number; lap: number; rate: number; id: string; ap: number } | null = null

  for (const q of relevantQuests) {
    const rate = getQuestItemDropRate(q.id, itemId, dropRatesByQuest)
    if (rate <= 0) continue
    const lap = Math.max(1, Math.ceil((target - LP_EPSILON) / rate))
    if (maxPods !== undefined && questPodCost(q, podFreeQuestIds) * lap > maxPods) continue
    const effAp = effectiveApByQuest.get(q.id) ?? q.ap
    const cand = { totalAp: lap * effAp, lap, rate, id: q.id, ap: effAp }
    if (isBetterSingleItemApCandidate(cand, bestMeta)) {
      bestQuest = q
      bestMeta = cand
    }
  }

  if (!bestQuest || !bestMeta) return null
  return {
    id: bestQuest.id,
    section: bestQuest.section,
    area: bestQuest.area,
    name: bestQuest.name,
    ap: bestMeta.ap,
    lap: bestMeta.lap,
  }
}

type QuestDropEntry = {
  questId: string
  dropRate: number
}

type RefinementContext = {
  relevantQuests: Quest[]
  constraints: Map<string, number>
  apByQuest: Map<string, number>
  podCostByQuest: Map<string, number>
  constrainedDropsByQuest: Map<string, DropRate[]>
  questsByItem: Map<string, QuestDropEntry[]>
  objective: string
  maxPods?: number
}

type PlanMetrics = {
  totalAp: number
  totalLap: number
  totalPods: number
}

type PlanState = {
  laps: Map<string, number>
  totals: Map<string, number>
  metrics: PlanMetrics
}

const MAX_LOCAL_SEARCH_PASSES = 4
const MAX_LOCAL_SEARCH_REPAIR_STEPS = 12
const MAX_2OPT_CANDIDATES = 14
const MAX_2OPT_TRIALS_PER_PASS = 60

const buildRefinementContext = (
  prepared: PreparedSolveIndex,
  objective: string,
  maxPods?: number
): RefinementContext => {
  const apByQuest = new Map<string, number>()
  const podCostByQuest = new Map<string, number>()
  const constrainedDropsByQuest = new Map<string, DropRate[]>()
  const questsByItem = new Map<string, QuestDropEntry[]>()

  for (const q of prepared.relevantQuests) {
    apByQuest.set(q.id, prepared.effectiveApByQuest.get(q.id) ?? q.ap)
    podCostByQuest.set(q.id, questPodCost(q, prepared.podFreeQuestIds))
    const drops = prepared.dropRatesByQuest.get(q.id) ?? []
    const constrained: DropRate[] = []
    for (const dr of drops) {
      if (dr.drop_rate <= 0 || !prepared.constraints.has(dr.item_id)) continue
      constrained.push(dr)
      let list = questsByItem.get(dr.item_id)
      if (!list) {
        list = []
        questsByItem.set(dr.item_id, list)
      }
      list.push({ questId: q.id, dropRate: dr.drop_rate })
    }
    constrainedDropsByQuest.set(q.id, constrained)
  }

  for (const list of questsByItem.values()) {
    list.sort((a, b) => compareQuestIds(a.questId, b.questId))
  }

  return {
    relevantQuests: prepared.relevantQuests,
    constraints: prepared.constraints,
    apByQuest,
    podCostByQuest,
    constrainedDropsByQuest,
    questsByItem,
    objective,
    maxPods,
  }
}

const buildPlanState = (
  laps: Map<string, number>,
  ctx: RefinementContext
): PlanState => {
  const totals = new Map<string, number>()
  let totalAp = 0
  let totalLap = 0
  let totalPods = 0

  for (const [questId, lap] of laps) {
    if (lap <= 0) continue
    totalLap += lap
    totalAp += lap * (ctx.apByQuest.get(questId) ?? 0)
    totalPods += lap * (ctx.podCostByQuest.get(questId) ?? 0)
    const drops = ctx.constrainedDropsByQuest.get(questId)
    if (!drops) continue
    for (const dr of drops) {
      totals.set(dr.item_id, (totals.get(dr.item_id) ?? 0) + dr.drop_rate * lap)
    }
  }

  return { laps, totals, metrics: { totalAp, totalLap, totalPods } }
}

const isStrictlyBetterMetrics = (
  cand: PlanMetrics,
  inc: PlanMetrics,
  objective: string,
  maxPods?: number
): boolean => {
  if (maxPods !== undefined) {
    const candOk = cand.totalPods <= maxPods
    const incOk = inc.totalPods <= maxPods
    if (candOk !== incOk) return candOk
    if (!candOk && cand.totalPods !== inc.totalPods) {
      return cand.totalPods < inc.totalPods
    }
  }
  if (objective === 'lap') {
    return (
      cand.totalLap < inc.totalLap ||
      (cand.totalLap === inc.totalLap && cand.totalAp < inc.totalAp)
    )
  }
  return (
    cand.totalAp < inc.totalAp ||
    (cand.totalAp === inc.totalAp && cand.totalLap < inc.totalLap)
  )
}

const applyLapDelta = (
  plan: PlanState,
  questId: string,
  delta: number,
  ctx: RefinementContext
): void => {
  const nextLap = (plan.laps.get(questId) ?? 0) + delta
  if (nextLap <= 0) {
    plan.laps.delete(questId)
  } else {
    plan.laps.set(questId, nextLap)
  }
  plan.metrics.totalLap += delta
  plan.metrics.totalAp += delta * (ctx.apByQuest.get(questId) ?? 0)
  plan.metrics.totalPods += delta * (ctx.podCostByQuest.get(questId) ?? 0)
  const drops = ctx.constrainedDropsByQuest.get(questId)
  if (!drops) return
  for (const dr of drops) {
    plan.totals.set(dr.item_id, (plan.totals.get(dr.item_id) ?? 0) + dr.drop_rate * delta)
  }
}

const pickNextLapPruneQuestId = (
  plan: PlanState,
  ctx: RefinementContext
): { questId: string; removable: number } | null => {
  let bestId: string | null = null
  let bestRemovable = 0
  let bestAp = -1
  for (const [questId, lap] of plan.laps) {
    if (!Number.isSafeInteger(lap) || lap <= 0) continue
    const drops = ctx.constrainedDropsByQuest.get(questId) ?? []
    const removable = computeRemovableLaps(lap, drops, ctx.constraints, plan.totals)
    if (removable <= 0) continue
    const ap = ctx.apByQuest.get(questId) ?? 0
    const isBetter =
      bestId === null ||
      removable > bestRemovable ||
      (removable === bestRemovable && ap > bestAp) ||
      (removable === bestRemovable && ap === bestAp && compareQuestIds(questId, bestId) < 0)
    if (isBetter) {
      bestId = questId
      bestRemovable = removable
      bestAp = ap
    }
  }
  return bestId !== null ? { questId: bestId, removable: bestRemovable } : null
}

const prunePlanState = (plan: PlanState, ctx: RefinementContext): void => {
  if (ctx.objective === 'lap') {
    const maxIterations = plan.laps.size * 2
    let iterations = 0
    let next = pickNextLapPruneQuestId(plan, ctx)
    while (next !== null && iterations < maxIterations) {
      applyLapDelta(plan, next.questId, -next.removable, ctx)
      iterations += 1
      next = pickNextLapPruneQuestId(plan, ctx)
    }
    return
  }

  const orderedIds = Array.from(plan.laps.keys()).sort((a, b) => {
    const apDiff = (ctx.apByQuest.get(b) ?? 0) - (ctx.apByQuest.get(a) ?? 0)
    return apDiff !== 0 ? apDiff : compareQuestIds(a, b)
  })
  for (const questId of orderedIds) {
    const lap = plan.laps.get(questId) ?? 0
    if (!Number.isSafeInteger(lap) || lap <= 0) continue
    const drops = ctx.constrainedDropsByQuest.get(questId) ?? []
    const maxDecrement = computeRemovableLaps(lap, drops, ctx.constraints, plan.totals)
    if (maxDecrement > 0) {
      applyLapDelta(plan, questId, -maxDecrement, ctx)
    }
    if (
      (plan.laps.get(questId) ?? 0) > 0 &&
      canDecrementQuestLap(drops, ctx.constraints, plan.totals)
    ) {
      applyLapDelta(plan, questId, -1, ctx)
    }
  }
}

const collectDeficits = (
  totals: Map<string, number>,
  constraints: Map<string, number>
): Map<string, number> => {
  const deficits = new Map<string, number>()
  for (const [itemId, target] of constraints) {
    const diff = target - (totals.get(itemId) ?? 0)
    if (diff > LP_EPSILON) {
      deficits.set(itemId, diff)
    }
  }
  return deficits
}

const isBetterRepairChoice = (
  cand: { score: number; progress: number; ap: number; questId: string },
  best: { score: number; progress: number; ap: number; questId: string } | null
): boolean => {
  if (best === null) return true
  if (Math.abs(cand.score - best.score) > LP_EPSILON) return cand.score < best.score
  if (Math.abs(cand.progress - best.progress) > LP_EPSILON) return cand.progress > best.progress
  if (cand.ap !== best.ap) return cand.ap < best.ap
  return compareQuestIds(cand.questId, best.questId) < 0
}

const scoreRepairCandidate = (
  questId: string,
  progress: number,
  ctx: RefinementContext
): { score: number; progress: number; ap: number; questId: string } => {
  const ap = ctx.apByQuest.get(questId) ?? 0
  let score: number
  if (ctx.objective === 'lap') {
    score = 1 / progress
  } else {
    score = ap === 0 ? -progress : ap / progress
  }
  return { score, progress, ap, questId }
}

const accumulateItemRepairProgress = (
  entries: QuestDropEntry[],
  deficit: number,
  currentPods: number,
  ctx: RefinementContext,
  progressByQuest: Map<string, number>,
  excludedQuestIds?: ReadonlySet<string>
): void => {
  for (const entry of entries) {
    if (excludedQuestIds?.has(entry.questId)) continue
    const podCost = ctx.podCostByQuest.get(entry.questId) ?? 0
    if (ctx.maxPods !== undefined && currentPods + podCost > ctx.maxPods) continue
    const frac = Math.min(deficit, entry.dropRate) / deficit
    progressByQuest.set(entry.questId, (progressByQuest.get(entry.questId) ?? 0) + frac)
  }
}

const pickBestRepairQuest = (
  deficits: Map<string, number>,
  currentPods: number,
  ctx: RefinementContext,
  excludedQuestIds?: ReadonlySet<string>
): string | null => {
  const progressByQuest = new Map<string, number>()
  for (const [itemId, deficit] of deficits) {
    const entries = ctx.questsByItem.get(itemId)
    if (!entries) continue
    accumulateItemRepairProgress(
      entries,
      deficit,
      currentPods,
      ctx,
      progressByQuest,
      excludedQuestIds
    )
  }

  let best: { score: number; progress: number; ap: number; questId: string } | null = null
  for (const [questId, progress] of progressByQuest) {
    if (progress <= 0) continue
    const cand = scoreRepairCandidate(questId, progress, ctx)
    if (isBetterRepairChoice(cand, best)) {
      best = cand
    }
  }
  return best ? best.questId : null
}

const repairPlanState = (
  plan: PlanState,
  ctx: RefinementContext,
  maxSteps: number,
  excludedQuestIds?: ReadonlySet<string>
): boolean => {
  let deficits = collectDeficits(plan.totals, ctx.constraints)
  let steps = 0
  while (deficits.size > 0) {
    if (steps >= maxSteps) return false
    const bestQuestId = pickBestRepairQuest(
      deficits,
      plan.metrics.totalPods,
      ctx,
      excludedQuestIds
    )
    if (bestQuestId === null) return false
    applyLapDelta(plan, bestQuestId, 1, ctx)
    steps += 1
    deficits = collectDeficits(plan.totals, ctx.constraints)
  }
  return true
}

const clonePlanState = (plan: PlanState): PlanState => ({
  laps: new Map(plan.laps),
  totals: new Map(plan.totals),
  metrics: { ...plan.metrics },
})

const buildFlooredLpCandidate = (
  solveResult: Record<string, unknown>,
  ctx: RefinementContext
): PlanState | null => {
  const flooredLaps = new Map<string, number>()
  for (const q of ctx.relevantQuests) {
    const raw = solveResult[q.id]
    if (typeof raw !== 'number' || raw <= LP_EPSILON) continue
    const floored = Math.floor(raw + LP_EPSILON)
    if (floored > 0) {
      flooredLaps.set(q.id, floored)
    }
  }
  const plan = buildPlanState(flooredLaps, ctx)
  if (ctx.maxPods !== undefined && plan.metrics.totalPods > ctx.maxPods) {
    return null
  }
  const maxSteps = Math.max(64, ctx.constraints.size * 4)
  if (!repairPlanState(plan, ctx, maxSteps)) {
    return null
  }
  prunePlanState(plan, ctx)
  return plan
}

const tryDestroyAndRepair = (
  base: PlanState,
  removals: ReadonlyArray<[string, number]>,
  ctx: RefinementContext
): PlanState | null => {
  const cand = clonePlanState(base)
  const excluded = new Set<string>()
  for (const [questId, count] of removals) {
    excluded.add(questId)
    applyLapDelta(cand, questId, -count, ctx)
  }
  if (!repairPlanState(cand, ctx, MAX_LOCAL_SEARCH_REPAIR_STEPS, excluded)) {
    return null
  }
  prunePlanState(cand, ctx)
  if (!isStrictlyBetterMetrics(cand.metrics, base.metrics, ctx.objective, ctx.maxPods)) {
    return null
  }
  return cand
}

const sortActiveQuestIdsForSearch = (
  plan: PlanState,
  ctx: RefinementContext
): string[] =>
  Array.from(plan.laps.keys()).sort((a, b) => {
    if (ctx.objective === 'lap') {
      const lapDiff = (plan.laps.get(a) ?? 0) - (plan.laps.get(b) ?? 0)
      if (lapDiff !== 0) return lapDiff
    }
    const apDiff = (ctx.apByQuest.get(b) ?? 0) - (ctx.apByQuest.get(a) ?? 0)
    if (apDiff !== 0) return apDiff
    return compareQuestIds(a, b)
  })

const runOneOptPass = (
  current: PlanState,
  activeIds: string[],
  ctx: RefinementContext
): PlanState | null => {
  for (const questId of activeIds) {
    const lap = current.laps.get(questId) ?? 0
    if (lap <= 0) continue
    const singleDec = tryDestroyAndRepair(current, [[questId, 1]], ctx)
    if (singleDec !== null) return singleDec
    if (lap > 1 && lap <= 3) {
      const fullDrop = tryDestroyAndRepair(current, [[questId, lap]], ctx)
      if (fullDrop !== null) return fullDrop
    }
  }
  return null
}

const runTwoOptPass = (
  current: PlanState,
  activeIds: string[],
  ctx: RefinementContext
): PlanState | null => {
  const capped = activeIds.slice(0, MAX_2OPT_CANDIDATES)
  let trials = 0
  for (const [i, q1] of capped.entries()) {
    for (const q2 of capped.slice(i + 1)) {
      if (trials >= MAX_2OPT_TRIALS_PER_PASS) return null
      trials += 1
      const improved = tryDestroyAndRepair(
        current,
        [
          [q1, 1],
          [q2, 1],
        ],
        ctx
      )
      if (improved !== null) return improved
    }
  }
  return null
}

const planStateToResultQuests = (
  plan: PlanState,
  ctx: RefinementContext
): Result['quests'] => {
  const result: Result['quests'] = []
  for (const q of ctx.relevantQuests) {
    const lap = plan.laps.get(q.id) ?? 0
    if (lap <= 0) continue
    result.push({
      id: q.id,
      section: q.section,
      area: q.area,
      name: q.name,
      ap: ctx.apByQuest.get(q.id) ?? q.ap,
      lap,
    })
  }
  return result
}

const refineMultiItemPlan = (
  baselineQuests: Result['quests'],
  solveResult: Record<string, unknown>,
  prepared: PreparedSolveIndex,
  objective: string,
  effectiveMaxPods?: number
): Result['quests'] => {
  const ctx = buildRefinementContext(prepared, objective, effectiveMaxPods)
  const baseLaps = new Map<string, number>()
  for (const q of baselineQuests) {
    if (q.lap > 0) baseLaps.set(q.id, q.lap)
  }
  let best = buildPlanState(baseLaps, ctx)

  const floored = buildFlooredLpCandidate(solveResult, ctx)
  if (
    floored !== null &&
    isStrictlyBetterMetrics(floored.metrics, best.metrics, objective, effectiveMaxPods)
  ) {
    best = floored
  }

  for (let pass = 0; pass < MAX_LOCAL_SEARCH_PASSES; pass += 1) {
    const activeIds = sortActiveQuestIdsForSearch(best, ctx)
    const oneOpt = runOneOptPass(best, activeIds, ctx)
    if (oneOpt !== null) {
      best = oneOpt
      continue
    }
    const twoOpt = runTwoOptPass(best, activeIds, ctx)
    if (twoOpt !== null) {
      best = twoOpt
      continue
    }
    break
  }

  return planStateToResultQuests(best, ctx)
}

const shouldReplaceSingleItemPlan = (
  improved: Result['quests'][number],
  currentQuests: Result['quests'],
  objective: string,
  effectiveMaxPods: number | undefined,
  podFreeQuestIds?: ReadonlySet<string>
): boolean => {
  const currentMetrics: PlanMetrics = {
    totalAp: currentQuests.reduce((acc, q) => acc + q.ap * q.lap, 0),
    totalLap: currentQuests.reduce((acc, q) => acc + q.lap, 0),
    totalPods: computeTotalPods(currentQuests, podFreeQuestIds),
  }
  const candMetrics: PlanMetrics = {
    totalAp: improved.ap * improved.lap,
    totalLap: improved.lap,
    totalPods: questPodCost(improved, podFreeQuestIds) * improved.lap,
  }
  if (isStrictlyBetterMetrics(candMetrics, currentMetrics, objective, effectiveMaxPods)) {
    return true
  }
  const sameScore =
    candMetrics.totalAp === currentMetrics.totalAp &&
    candMetrics.totalLap === currentMetrics.totalLap
  const podsOk = effectiveMaxPods === undefined || candMetrics.totalPods <= effectiveMaxPods
  return sameScore && podsOk && currentQuests.length === 1
}

const applySingleItemExactSelection = (
  resultQuests: Result['quests'],
  objective: string,
  prepared: PreparedSolveIndex,
  effectiveMaxPods?: number
): Result['quests'] => {
  const [[itemId, target]] = Array.from(prepared.constraints.entries())
  if (objective === 'lap') {
    const minLap = resultQuests.reduce((acc, q) => acc + q.lap, 0)
    if (minLap <= 0) return resultQuests
    const eligible =
      effectiveMaxPods !== undefined
        ? prepared.relevantQuests.filter(
            (q) => questPodCost(q, prepared.podFreeQuestIds) * minLap <= effectiveMaxPods
          )
        : prepared.relevantQuests
    const improved = selectBestSingleItemLapQuest(
      itemId,
      target,
      minLap,
      eligible,
      prepared.effectiveApByQuest,
      prepared.dropRatesByQuest
    )
    if (
      improved &&
      shouldReplaceSingleItemPlan(
        improved,
        resultQuests,
        objective,
        effectiveMaxPods,
        prepared.podFreeQuestIds
      )
    ) {
      return [improved]
    }
    return resultQuests
  }

  const improved = selectBestSingleItemApQuest(
    itemId,
    target,
    prepared.relevantQuests,
    prepared.effectiveApByQuest,
    prepared.dropRatesByQuest,
    { maxPods: effectiveMaxPods, podFreeQuestIds: prepared.podFreeQuestIds }
  )
  if (
    improved &&
    shouldReplaceSingleItemPlan(
      improved,
      resultQuests,
      objective,
      effectiveMaxPods,
      prepared.podFreeQuestIds
    )
  ) {
    return [improved]
  }
  return resultQuests
}

const cloneResultWithParams = (source: Result, params: Params): Result => ({
  ...source,
  params,
  quests: source.quests.map((q) => ({ ...q })),
  items: source.items.map((i) => ({ ...i })),
  drop_rates: source.drop_rates.map((dr) => ({ ...dr })),
  skipped_items: source.skipped_items ? [...source.skipped_items] : undefined,
})

const haveSameSkippedItems = (a: Result, b: Result): boolean => {
  const aSkipped = a.skipped_items ?? []
  const bSkipped = b.skipped_items ?? []
  if (aSkipped.length !== bSkipped.length) return false
  if (aSkipped.length === 0) return true
  const bSet = new Set(bSkipped)
  return aSkipped.every((id) => bSet.has(id))
}

const isBetterForAp = (candidate: Result, current: Result): boolean =>
  candidate.total_ap < current.total_ap ||
  (candidate.total_ap === current.total_ap && candidate.total_lap < current.total_lap)

const isBetterForLap = (candidate: Result, current: Result): boolean =>
  candidate.total_lap < current.total_lap ||
  (candidate.total_lap === current.total_lap && candidate.total_ap < current.total_ap)

/**
 * Pure cross-mode reconciliation for `solveBoth`.
 * When both modes are feasible (non-empty quest plans), ensures:
 * - Budget compliance takes strict precedence: when one mode is within budget
 *   (`!pod_budget_exceeded_by_rounding`) and the sibling mode is over budget with
 *   matching `skipped_items`, the compliant sibling replaces the over-budget mode.
 * - When both modes share the same budget compliance status:
 *   - `ap` is replaced with `lap` (preserving `ap.params`) if `lap` has strictly lower `total_ap`,
 *     or equal `total_ap` with strictly lower `total_lap`.
 *   - `lap` is replaced with `ap` (preserving `lap.params`) if `ap` has strictly lower `total_lap`,
 *     or equal `total_lap` with strictly lower `total_ap`.
 */
export const reconcileBothResults = (ap: Result, lap: Result): BothResult => {
  if (ap.quests.length === 0 || lap.quests.length === 0) {
    return { ap, lap }
  }

  const apWithinBudget = !ap.pod_budget_exceeded_by_rounding
  const lapWithinBudget = !lap.pod_budget_exceeded_by_rounding

  if (apWithinBudget !== lapWithinBudget) {
    if (!haveSameSkippedItems(ap, lap)) {
      return { ap, lap }
    }
    return {
      ap: apWithinBudget ? ap : cloneResultWithParams(lap, ap.params),
      lap: lapWithinBudget ? lap : cloneResultWithParams(ap, lap.params),
    }
  }

  const useLapForAp = isBetterForAp(lap, ap)
  const useApForLap = isBetterForLap(ap, lap)

  return {
    ap: useLapForAp ? cloneResultWithParams(lap, ap.params) : ap,
    lap: useApForLap ? cloneResultWithParams(ap, lap.params) : lap,
  }
}

const buildModel = (
  objective: string,
  prepared: PreparedSolveIndex,
  maxPodsOverride?: number
): solver.Model => {
  const constraints: Record<string, { min?: number; max?: number }> = Object.fromEntries(
    Array.from(prepared.constraints, ([itemId, min]) => [itemId, { min }])
  )
  const effectiveMaxPods = maxPodsOverride ?? prepared.maxPods
  if (effectiveMaxPods !== undefined && effectiveMaxPods > 0) {
    constraints.totalPods = { max: effectiveMaxPods }
  }
  const eps = computeTieBreakEpsilon(
    objective,
    prepared.relevantQuests,
    prepared.effectiveApByQuest
  )
  const isLap = objective === 'lap'
  const variables: Record<string, Record<string, number>> = Object.fromEntries(
    Array.from(prepared.variableTemplates, ([questId, template]) => [
      questId,
      {
        ...template,
        objectiveCost: isLap
          ? template.totalRuns + eps * template.totalAp
          : template.totalAp + eps * template.totalRuns,
      },
    ])
  )
  return {
    optimize: 'objectiveCost',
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

const buildFeasibleResult = (
  drops: Drops,
  params: Params,
  prepared: PreparedSolveIndex,
  resultQuests: Result['quests']
): Result => {
  const actualCounts = accumulateActualCounts(resultQuests, prepared.dropRatesByQuest)
  const resultItems = drops.items
    .filter((item) => prepared.constraints.has(item.id))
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
  const total_pods = computeTotalPods(resultQuests, prepared.podFreeQuestIds)

  return {
    params,
    quests: resultQuests,
    items: resultItems,
    drop_rates: resultDropRates,
    total_lap,
    total_ap,
    total_pods,
    skipped_items: [...prepared.skippedItems],
  }
}

const runSingleSolve = (
  drops: Drops,
  params: Params,
  prepared: PreparedSolveIndex,
  maxPodsOverride?: number
): Result => {
  const solveResult = solver.Solve(buildModel(params.objective, prepared, maxPodsOverride))

  if (!solveResult.feasible) {
    return {
      params,
      quests: [],
      items: [],
      drop_rates: [],
      total_lap: 0,
      total_ap: 0,
      total_pods: 0,
      skipped_items: [...prepared.skippedItems],
    }
  }

  // Ignore floating-point dust <= LP_EPSILON before ceiling, then greedily prune redundant laps
  const roundedQuests = roundLpQuests(
    prepared.relevantQuests,
    solveResult,
    prepared.effectiveApByQuest
  )

  const effectiveMaxPods = maxPodsOverride ?? prepared.maxPods
  let resultQuests = pruneRedundantLaps(
    roundedQuests,
    prepared.constraints,
    prepared.dropRatesByQuest,
    params.objective,
    effectiveMaxPods !== undefined && effectiveMaxPods > 0
      ? { prioritizePodQuests: true, podFreeQuestIds: prepared.podFreeQuestIds }
      : undefined
  )

  if (prepared.constraints.size === 1) {
    resultQuests = applySingleItemExactSelection(
      resultQuests,
      params.objective,
      prepared,
      effectiveMaxPods
    )
  } else if (prepared.constraints.size > 1 && resultQuests.length > 0) {
    resultQuests = refineMultiItemPlan(
      resultQuests,
      solveResult,
      prepared,
      params.objective,
      effectiveMaxPods
    )
  }

  return buildFeasibleResult(drops, params, prepared, resultQuests)
}

const MAX_POD_TIGHTENING_ATTEMPTS = 4

const preservesSkippedItems = (candidate: Result, baseline: Result): boolean =>
  (candidate.skipped_items?.length ?? 0) === (baseline.skipped_items?.length ?? 0)

const isBetterObjective = (
  candidate: Result,
  current: Result,
  objective: string
): boolean =>
  objective === 'lap'
    ? isBetterForLap(candidate, current)
    : isBetterForAp(candidate, current)

const shouldPreferZeroPodBaseline = (
  zeroPod: Result,
  current: Result,
  objective: string
): boolean => {
  if (zeroPod.quests.length === 0 || !preservesSkippedItems(zeroPod, current)) {
    return false
  }
  if (current.pod_budget_exceeded_by_rounding) {
    return true
  }
  return objective === 'lap'
    ? zeroPod.total_lap <= current.total_lap
    : zeroPod.total_ap <= current.total_ap
}

const computeNextTightenedCap = (
  currentCap: number,
  lastOvershoot: number,
  lowInfeasible: number
): number | null => {
  const step = Math.max(1, lastOvershoot)
  const target = Math.max(0, currentCap - step)
  if (target > lowInfeasible) {
    return target
  }
  const midpoint = Math.ceil((lowInfeasible + currentCap) / 2)
  return midpoint < currentCap ? midpoint : null
}

const repairPodBudgetOvershoot = (
  drops: Drops,
  params: Params,
  prepared: PreparedSolveIndex,
  initial: Result,
  maxPods: number,
  getZeroPodResult: () => Result
): Result => {
  let currentCap = maxPods
  let lastOvershoot = (initial.total_pods ?? 0) - maxPods
  let lowInfeasible = -1
  let bestCompliant: Result | null = null

  for (let attempt = 0; attempt < MAX_POD_TIGHTENING_ATTEMPTS; attempt += 1) {
    const nextCap = computeNextTightenedCap(currentCap, lastOvershoot, lowInfeasible)
    if (nextCap === null) break

    const candidate =
      nextCap === 0
        ? getZeroPodResult()
        : runSingleSolve(drops, params, prepared, nextCap)

    if (candidate.quests.length === 0 || !preservesSkippedItems(candidate, initial)) {
      lowInfeasible = nextCap
      continue
    }

    const candidatePods = candidate.total_pods ?? 0
    if (candidatePods <= maxPods) {
      if (!bestCompliant || isBetterObjective(candidate, bestCompliant, params.objective)) {
        bestCompliant = candidate
      }
      break
    }

    currentCap = nextCap
    lastOvershoot = candidatePods - maxPods
  }

  if (bestCompliant) {
    return bestCompliant
  }

  return {
    ...initial,
    pod_budget_exceeded_by_rounding: true,
  }
}

const createZeroPodRunner = (
  drops: Drops,
  params: Params,
  options: PreparedSolveOptions
) => {
  let zeroPodPrepared: PreparedSolveIndex | undefined
  const zeroPodResults = new Map<string, Result>()

  const getZeroPodResult = (objective: string, targetParams: Params): Result => {
    const cached = zeroPodResults.get(objective)
    if (cached) return cached
    if (!zeroPodPrepared) {
      zeroPodPrepared = prepareSolveIndex(drops, { ...params, maxPods: 0 }, options)
    }
    const result = runSingleSolve(drops, targetParams, zeroPodPrepared)
    zeroPodResults.set(objective, result)
    return result
  }

  return { getZeroPodResult, zeroPodResults }
}

const solvePrepared = (
  drops: Drops,
  params: Params,
  prepared: PreparedSolveIndex,
  getZeroPodResult: (objective: string, targetParams: Params) => Result
): Result => {
  const initial = runSingleSolve(drops, params, prepared)
  const maxPods = prepared.maxPods
  if (maxPods === undefined || maxPods <= 0 || initial.quests.length === 0) {
    return initial
  }

  const getZeroPod = () => getZeroPodResult(params.objective, params)
  const repaired =
    (initial.total_pods ?? 0) > maxPods
      ? repairPodBudgetOvershoot(drops, params, prepared, initial, maxPods, getZeroPod)
      : initial

  if ((repaired.total_pods ?? 0) === 0) {
    return repaired
  }

  const zeroPod = getZeroPod()
  if (shouldPreferZeroPodBaseline(zeroPod, repaired, params.objective)) {
    return zeroPod
  }

  return repaired
}

export const solve = (
  drops: Drops,
  params: Params,
  options: SolveOptions = {}
): Result => {
  const resolved: PreparedSolveOptions = {
    applyCampaigns: options.applyCampaigns ?? false,
    nowSec: options.nowSec ?? Math.floor(Date.now() / 1000),
    podFreeQuestIds: options.podFreeQuestIds,
  }
  const prepared = prepareSolveIndex(drops, params, resolved)
  const { getZeroPodResult } = createZeroPodRunner(drops, params, resolved)
  return solvePrepared(drops, params, prepared, getZeroPodResult)
}

const pickZeroPodCandidate = (
  zeroCandidates: Result[],
  current: Result,
  objective: 'ap' | 'lap'
): Result => {
  let best = current
  for (const candidate of zeroCandidates) {
    if (candidate.quests.length === 0 || !preservesSkippedItems(candidate, current)) {
      continue
    }
    const beats =
      (best.total_pods ?? 0) > 0
        ? shouldPreferZeroPodBaseline(candidate, best, objective)
        : isBetterObjective(candidate, best, objective)
    if (beats) {
      best = cloneResultWithParams(candidate, current.params)
    }
  }
  return best
}

export const solveBoth = (
  drops: Drops,
  params: Params,
  options: SolveOptions = {}
): BothResult => {
  const resolved: PreparedSolveOptions = {
    applyCampaigns: options.applyCampaigns ?? false,
    nowSec: options.nowSec ?? Math.floor(Date.now() / 1000),
    podFreeQuestIds: options.podFreeQuestIds,
  }
  const prepared = prepareSolveIndex(drops, params, resolved)
  const { getZeroPodResult, zeroPodResults } = createZeroPodRunner(drops, params, resolved)
  const ap = solvePrepared(drops, { ...params, objective: 'ap' }, prepared, getZeroPodResult)
  const lap = solvePrepared(drops, { ...params, objective: 'lap' }, prepared, getZeroPodResult)
  const reconciled = reconcileBothResults(ap, lap)

  if (prepared.maxPods === undefined || prepared.maxPods <= 0 || zeroPodResults.size === 0) {
    return reconciled
  }

  const zeroCandidates = Array.from(zeroPodResults.values())
  const finalAp = pickZeroPodCandidate(zeroCandidates, reconciled.ap, 'ap')
  const finalLap = pickZeroPodCandidate(zeroCandidates, reconciled.lap, 'lap')
  return reconcileBothResults(finalAp, finalLap)
}
