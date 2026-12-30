import { Drops } from '../get-drops'
import {
  EVENT_CRAFT_RECIPES_2026,
  EventCraftRecipe,
  IngredientCounts,
} from '../../data/event-craft-recipes'
import { computeSingleItemUnitCosts } from './base-values'
import {
  classifyByBurden,
  evaluateResidualCost,
  solveEvenBurden,
} from './even-burden'
import { calculateLeftovers } from './lp-models'
import {
  buildAllocations,
  createSolverContext,
  executeSolveStages,
} from './lp-solver'
import type {
  EventCraftPatternId,
  EventCraftPatternMetric,
  EventCraftPatternResult,
  EventCraftPlanOptions,
  EventCraftPlanResult,
  EventCraftSolverResult,
  SolverContext,
} from './types'

type PatternResultInput = {
  id: EventCraftPatternId
  metric: EventCraftPatternMetric
  ctx: SolverContext
  counts: Map<string, number>
  owned: IngredientCounts
  baseValues: Map<string, number>
  baselineTurn: number
  baselineAp: number
  residualTurn: number
  residualAp: number
  classification: ReturnType<typeof classifyByBurden>
}

const toPatternResult = (
  input: PatternResultInput,
): EventCraftPatternResult => {
  const classified = input.classification
  const built = buildAllocations(
    input.ctx.recipes,
    classified.deficit,
    classified.surplus,
    classified.savings,
    input.baseValues,
    input.ctx.farmableNeed,
  )
  const selectedResidual =
    input.metric === 'ap' ? input.residualAp : input.residualTurn
  const selectedBaseline =
    input.metric === 'ap' ? input.baselineAp : input.baselineTurn
  return {
    id: input.id,
    metric: input.metric,
    allocations: built.allocations,
    totalCrafted: built.totalDeficitCrafted + built.totalSurplusCrafted,
    totalDeficitCrafted: built.totalDeficitCrafted,
    totalSurplusCrafted: built.totalSurplusCrafted,
    totalSaved: Math.max(0, selectedBaseline - selectedResidual),
    totalSurplusValue: built.totalSurplusValue,
    spentIngredients: built.spentIngredients,
    leftoverIngredients: calculateLeftovers(
      input.owned,
      built.spentIngredients,
    ),
    residualTurnCost: input.residualTurn,
    residualApCost: input.residualAp,
    baselineTurnCost: input.baselineTurn,
    baselineApCost: input.baselineAp,
  }
}

const solverResultToPattern = (
  id: 'runs' | 'ap',
  metric: 'turn' | 'ap',
  result: EventCraftSolverResult,
  oppositeResidual: number,
  oppositeBaseline: number,
): EventCraftPatternResult => ({
  id,
  metric,
  allocations: result.allocations,
  totalCrafted: result.totalCrafted,
  totalDeficitCrafted: result.totalDeficitCrafted,
  totalSurplusCrafted: result.totalSurplusCrafted,
  totalSaved: result.totalSaved,
  totalSurplusValue: result.totalSurplusValue,
  spentIngredients: result.spentIngredients,
  leftoverIngredients: result.leftoverIngredients,
  residualTurnCost: metric === 'turn' ? result.optimalCost : oppositeResidual,
  residualApCost: metric === 'ap' ? result.optimalCost : oppositeResidual,
  baselineTurnCost: metric === 'turn' ? result.baselineCost : oppositeBaseline,
  baselineApCost: metric === 'ap' ? result.baselineCost : oppositeBaseline,
})

const executePatternAllocation = (
  ctx: SolverContext,
  owned: IngredientCounts,
  baseValues: Map<string, number>,
): EventCraftSolverResult => {
  const { allocated, optimalCost } = executeSolveStages(
    ctx,
    owned,
    baseValues,
    ctx.recipes,
    false,
  )
  return {
    allocations: allocated.allocations,
    totalCrafted: allocated.totalDeficitCrafted,
    totalDeficitCrafted: allocated.totalDeficitCrafted,
    totalSurplusCrafted: 0,
    totalSaved: Math.max(0, ctx.baselineCost - optimalCost),
    totalSurplusValue: 0,
    spentIngredients: allocated.spentIngredients,
    leftoverIngredients: calculateLeftovers(owned, allocated.spentIngredients),
    baselineCost: ctx.baselineCost,
    optimalCost,
  }
}

export const foldEventCraftPatterns = (
  patternsInOrder: readonly EventCraftPatternResult[],
): EventCraftPlanResult => {
  const positiveKey = (pattern: EventCraftPatternResult) =>
    pattern.allocations
      .filter((allocation) => allocation.totalCount > 0)
      .map((allocation) => `${allocation.recipe.id}:${allocation.totalCount}`)
      .sort((a, b) => a.localeCompare(b))
      .join('|')
  const displayed: EventCraftPatternResult[] = []
  const aliases = new Map<EventCraftPatternId, EventCraftPatternId[]>()
  const absorbedInto: EventCraftPlanResult['absorbedInto'] = {}
  for (const pattern of patternsInOrder) {
    if (pattern.id === 'runs') {
      displayed.push(pattern)
      continue
    }
    const match = displayed.find(
      (candidate) => positiveKey(candidate) === positiveKey(pattern),
    )
    if (!match) {
      displayed.push(pattern)
      continue
    }
    aliases.set(match.id, [...(aliases.get(match.id) ?? []), pattern.id])
    if (pattern.id === 'ap') absorbedInto.ap = match.id
    else if (pattern.id === 'even-turn') absorbedInto['even-turn'] = match.id
    else if (pattern.id === 'even-ap') absorbedInto['even-ap'] = match.id
    else absorbedInto.runs = match.id
  }
  return {
    patterns: displayed.map((pattern) => ({
      ...pattern,
      aliasOf: aliases.get(pattern.id) ?? [],
    })),
    absorbedInto,
  }
}

export const resolveVisiblePatternId = (
  plan: EventCraftPlanResult,
  id: EventCraftPatternId | string,
): EventCraftPatternId => {
  if (plan.patterns.some((pattern) => pattern.id === id))
    return id as EventCraftPatternId
  if (id === 'ap') return plan.absorbedInto.ap ?? 'runs'
  if (id === 'even-turn') return plan.absorbedInto['even-turn'] ?? 'runs'
  if (id === 'even-ap') return plan.absorbedInto['even-ap'] ?? 'runs'
  return plan.absorbedInto.runs ?? 'runs'
}

export const canPersistResolvedPattern = ({
  isDataReady,
  visiblePatternCount,
}: {
  isDataReady: boolean
  isPlanLoading?: boolean
  didPlanTimeout?: boolean
  visiblePatternCount: number
}) => isDataReady && visiblePatternCount > 0

const allocationCounts = (result: EventCraftSolverResult) =>
  new Map(
    result.allocations.map((allocation) => [
      allocation.recipe.id,
      allocation.totalCount,
    ]),
  )

const emitPrimaryPatternResults = (
  recipes: readonly EventCraftRecipe[],
  ownedIngredients: IngredientCounts,
  turn: ReturnType<typeof createSolverContext>,
  ap: ReturnType<typeof createSolverContext>,
  onPattern: (pattern: EventCraftPatternResult) => void,
) => {
  const runsResult = executePatternAllocation(
    turn.ctx,
    ownedIngredients,
    turn.singleItemBaseValues,
  )
  onPattern(
    solverResultToPattern(
      'runs',
      'turn',
      runsResult,
      evaluateResidualCost(ap.ctx, recipes, allocationCounts(runsResult), 'ap'),
      ap.ctx.baselineCost,
    ),
  )
  const apResult = executePatternAllocation(
    ap.ctx,
    ownedIngredients,
    ap.singleItemBaseValues,
  )
  onPattern(
    solverResultToPattern(
      'ap',
      'ap',
      apResult,
      evaluateResidualCost(
        turn.ctx,
        recipes,
        allocationCounts(apResult),
        'turn',
      ),
      turn.ctx.baselineCost,
    ),
  )
}

type EvenPatternsInput = {
  recipes: readonly EventCraftRecipe[]
  ownedIngredients: IngredientCounts
  turn: ReturnType<typeof createSolverContext>
  ap: ReturnType<typeof createSolverContext>
  unitTurn: Map<string, number>
  unitAp: Map<string, number>
  onPattern: (pattern: EventCraftPatternResult) => void
}

const evenShared = (input: EvenPatternsInput) => ({
  owned: input.ownedIngredients,
  baselineTurn: input.turn.ctx.baselineCost,
  baselineAp: input.ap.ctx.baselineCost,
})

const residualPair = (
  input: EvenPatternsInput,
  counts: Map<string, number>,
) => ({
  turn: evaluateResidualCost(input.turn.ctx, input.recipes, counts, 'turn'),
  ap: evaluateResidualCost(input.ap.ctx, input.recipes, counts, 'ap'),
})

const emitEvenTurnPattern = (input: EvenPatternsInput) => {
  const counts = solveEvenBurden(input.turn.ctx, input.unitTurn)
  const residual = residualPair(input, counts)
  input.onPattern(
    toPatternResult({
      id: 'even-turn',
      metric: 'turn',
      ctx: input.turn.ctx,
      counts,
      baseValues: input.turn.singleItemBaseValues,
      residualTurn: residual.turn,
      residualAp: residual.ap,
      classification: classifyByBurden(input.turn.ctx, counts, input.unitTurn),
      ...evenShared(input),
    }),
  )
}

const emitEvenApPattern = (input: EvenPatternsInput) => {
  const counts = solveEvenBurden(input.ap.ctx, input.unitAp)
  const residual = residualPair(input, counts)
  input.onPattern(
    toPatternResult({
      id: 'even-ap',
      metric: 'ap',
      ctx: input.ap.ctx,
      counts,
      baseValues: input.ap.singleItemBaseValues,
      residualTurn: residual.turn,
      residualAp: residual.ap,
      classification: classifyByBurden(input.ap.ctx, counts, input.unitAp),
      ...evenShared(input),
    }),
  )
}

const emitEvenPatterns = (input: EvenPatternsInput) => {
  emitEvenTurnPattern(input)
  emitEvenApPattern(input)
}

type AssembleEventCraftPatternsInput = {
  drops: Drops
  questIds: string[]
  recipes: readonly EventCraftRecipe[]
  ownedIngredients: IngredientCounts
  turn: ReturnType<typeof createSolverContext>
  ap: ReturnType<typeof createSolverContext>
  onPattern: (pattern: EventCraftPatternResult) => void
}

const assembleEventCraftPatterns = ({
  drops,
  questIds,
  recipes,
  ownedIngredients,
  turn,
  ap,
  onPattern,
}: AssembleEventCraftPatternsInput) => {
  emitPrimaryPatternResults(recipes, ownedIngredients, turn, ap, onPattern)
  emitEvenPatterns({
    recipes,
    ownedIngredients,
    turn,
    ap,
    unitTurn: computeSingleItemUnitCosts(
      drops,
      questIds,
      'turn',
      turn.ctx.farmableNeed.keys(),
      turn.ctx.itemsWithDropData,
    ),
    unitAp: computeSingleItemUnitCosts(
      drops,
      questIds,
      'ap',
      ap.ctx.farmableNeed.keys(),
      ap.ctx.itemsWithDropData,
    ),
    onPattern,
  })
}

export const computeEventCraftPlanProgressive = (
  drops: Drops,
  fullNeed: Record<string, number>,
  ownedIngredients: IngredientCounts,
  questIds: string[],
  options: EventCraftPlanOptions | undefined,
  onPattern: (pattern: EventCraftPatternResult) => void,
) => {
  const recipes = options?.recipes ?? EVENT_CRAFT_RECIPES_2026
  const turn = createSolverContext(drops, fullNeed, ownedIngredients, {
    mode: 'turn',
    questIds,
    recipes,
  })
  const ap = createSolverContext(drops, fullNeed, ownedIngredients, {
    mode: 'ap',
    questIds,
    recipes,
  })
  assembleEventCraftPatterns({
    drops,
    questIds,
    recipes,
    ownedIngredients,
    turn,
    ap,
    onPattern,
  })
}

export const computeEventCraftPlan = (
  drops: Drops,
  fullNeed: Record<string, number>,
  ownedIngredients: IngredientCounts,
  questIds: string[],
  options?: EventCraftPlanOptions,
): EventCraftPlanResult => {
  const patterns: EventCraftPatternResult[] = []
  computeEventCraftPlanProgressive(
    drops,
    fullNeed,
    ownedIngredients,
    questIds,
    options,
    (pattern) => {
      patterns.push(pattern)
    },
  )
  return foldEventCraftPatterns(patterns)
}
