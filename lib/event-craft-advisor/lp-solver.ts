import { Drops } from '../get-drops'
import {
  continuousOptimalCost,
  DenominatorMode,
} from '../material-selection-advisor'
import {
  EVENT_CRAFT_RECIPES_2026,
  EventCraftRecipe,
  IngredientCounts,
} from '../../data/event-craft-recipes'
import { computeSingleItemBaseValues } from './base-values'
import {
  calculateLeftovers,
  calculateRemainingIngredients,
  extractFarmableNeed,
  getRecipeYieldTargets,
  solveStage1,
  solveStage2,
  subtractCraftYieldsFromNeed,
} from './lp-models'
import {
  EPSILON,
  type CraftAllocationItem,
  type DeficitSaving,
  type EventCraftSolverOptions,
  type EventCraftSolverResult,
  type SolverContext,
} from './types'

const hasPositiveDeficit = (deficitCounts: Map<string, number>): boolean => {
  for (const count of deficitCounts.values()) {
    if (count > 0) return true
  }
  return false
}

const createZeroSavings = (
  recipes: readonly EventCraftRecipe[],
): Map<string, DeficitSaving> =>
  new Map(recipes.map((r) => [r.id, { totalSaved: 0, unitSaved: 0 }]))

const evaluateDeficitSavings = (
  ctx: SolverContext,
  recipes: readonly EventCraftRecipe[],
  deficitCounts: Map<string, number>,
  residualCost: number,
  stopOnFirstZero: boolean,
): {
  allocatedSavings: Map<string, DeficitSaving>
  firstZeroSaving: EventCraftRecipe | undefined
} => {
  const allocatedSavings = new Map<string, DeficitSaving>()
  const allowedQuestsList = Array.from(ctx.allowedQuests)
  let firstZeroSaving: EventCraftRecipe | undefined

  for (const recipe of recipes) {
    const count = deficitCounts.get(recipe.id) ?? 0
    if (count > 0 && Number.isFinite(residualCost)) {
      const withoutRecipeNeed = subtractCraftYieldsFromNeed(
        ctx.fullNeed,
        recipes,
        deficitCounts,
        recipe.id,
      )
      const costWithout = continuousOptimalCost(
        ctx.drops,
        withoutRecipeNeed,
        allowedQuestsList,
        ctx.mode,
      )
      const totalSaved = Math.max(0, costWithout - residualCost)
      allocatedSavings.set(recipe.id, {
        totalSaved,
        unitSaved: totalSaved / count,
      })
      if (costWithout - residualCost <= EPSILON) {
        firstZeroSaving ??= recipe
        if (stopOnFirstZero) {
          return { allocatedSavings, firstZeroSaving }
        }
      }
    } else {
      allocatedSavings.set(recipe.id, { totalSaved: 0, unitSaved: 0 })
    }
  }

  return { allocatedSavings, firstZeroSaving }
}

export const buildAllocations = (
  recipes: readonly EventCraftRecipe[],
  deficitCounts: Map<string, number>,
  surplusCounts: Map<string, number>,
  allocatedSavings: Map<string, { totalSaved: number; unitSaved: number }>,
  singleItemBaseValues: Map<string, number>,
  farmableNeed: Map<string, number>,
) => {
  const spentIngredients: IngredientCounts = {
    seafood: 0,
    meat: 0,
    vegetable: 0,
  }
  let totalDeficitCrafted = 0
  let totalSurplusCrafted = 0
  let totalSurplusValue = 0

  const allocations: CraftAllocationItem[] = recipes.map((recipe) => {
    const deficitCount = deficitCounts.get(recipe.id) ?? 0
    const surplusCount = surplusCounts.get(recipe.id) ?? 0
    const totalCount = deficitCount + surplusCount
    const recipeSaving = allocatedSavings.get(recipe.id) ?? {
      totalSaved: 0,
      unitSaved: 0,
    }
    const deficitSaved = recipeSaving.totalSaved
    const unitSaved = recipeSaving.unitSaved
    const surplusValue =
      (singleItemBaseValues.get(recipe.id) ?? 0) * surplusCount
    const deficitNeed = farmableNeed.get(recipe.targetItem.shortId) ?? 0

    const spent: IngredientCounts = {
      seafood: recipe.costs.seafood * totalCount,
      meat: recipe.costs.meat * totalCount,
      vegetable: recipe.costs.vegetable * totalCount,
    }

    spentIngredients.seafood += spent.seafood
    spentIngredients.meat += spent.meat
    spentIngredients.vegetable += spent.vegetable
    totalDeficitCrafted += deficitCount
    totalSurplusCrafted += surplusCount
    totalSurplusValue += surplusValue

    return {
      recipe,
      deficitCount,
      surplusCount,
      totalCount,
      unitSaved,
      deficitSaved,
      surplusValue,
      spentIngredients: spent,
      deficitNeed,
    }
  })

  return {
    allocations,
    spentIngredients,
    totalDeficitCrafted,
    totalSurplusCrafted,
    totalSurplusValue,
  }
}

type ContextBuilderOptions = {
  mode: DenominatorMode
  questIds: string[]
  recipes: readonly EventCraftRecipe[]
  providedBaseValues?: Map<string, number>
}

export const createSolverContext = (
  drops: Drops,
  fullNeed: Record<string, number>,
  ownedIngredients: IngredientCounts,
  options: ContextBuilderOptions,
): { ctx: SolverContext; singleItemBaseValues: Map<string, number> } => {
  const { mode, questIds, recipes, providedBaseValues } = options
  const itemsWithDropData = new Set(drops.drop_rates.map((dr) => dr.item_id))
  const allowedQuests = new Set(questIds)
  const baselineCost = continuousOptimalCost(drops, fullNeed, questIds, mode)
  const recipeYieldTargets = getRecipeYieldTargets(recipes)
  const farmableNeed = new Map(
    [...extractFarmableNeed(fullNeed, itemsWithDropData)].filter(([itemId]) =>
      recipeYieldTargets.has(itemId),
    ),
  )

  const ctx: SolverContext = {
    drops,
    fullNeed,
    farmableNeed,
    ownedIngredients,
    mode,
    allowedQuests,
    recipes,
    baselineCost,
    itemsWithDropData,
  }

  const singleItemBaseValues =
    providedBaseValues ??
    computeSingleItemBaseValues(drops, questIds, mode, {
      recipes,
      itemsWithDropData,
    })

  return { ctx, singleItemBaseValues }
}

const computeSurplusCounts = (
  exhaust: boolean,
  remainingIngredients: IngredientCounts,
  singleItemBaseValues: Map<string, number>,
  recipes: readonly EventCraftRecipe[],
): Map<string, number> => {
  const canCraftAny = recipes.some(
    (r) =>
      r.costs.seafood <= remainingIngredients.seafood &&
      r.costs.meat <= remainingIngredients.meat &&
      r.costs.vegetable <= remainingIngredients.vegetable,
  )

  if (exhaust && canCraftAny) {
    return solveStage2(remainingIngredients, singleItemBaseValues, recipes)
  }
  return new Map(recipes.map((r) => [r.id, 0]))
}

const dropDeficitsThatDoNotReduceResidual = (
  recipes: readonly EventCraftRecipe[],
  deficitCounts: Map<string, number>,
  allocatedSavings: Map<string, { totalSaved: number; unitSaved: number }>,
): { counts: Map<string, number>; dropped: boolean } => {
  const counts = new Map(deficitCounts)
  let dropped = false
  for (const recipe of recipes) {
    const count = counts.get(recipe.id) ?? 0
    const saved = allocatedSavings.get(recipe.id)?.totalSaved ?? 0
    if (count > 0 && saved <= EPSILON) {
      counts.set(recipe.id, 0)
      dropped = true
    }
  }
  return { counts, dropped }
}

const evaluateDeficitPlan = (
  ctx: SolverContext,
  deficitCounts: Map<string, number>,
  recipes: readonly EventCraftRecipe[],
) => {
  if (!hasPositiveDeficit(deficitCounts)) {
    return {
      residualCost: ctx.baselineCost,
      allocatedSavings: createZeroSavings(recipes),
    }
  }
  const remainingNeed = subtractCraftYieldsFromNeed(
    ctx.fullNeed,
    recipes,
    deficitCounts,
  )
  const residualCost = continuousOptimalCost(
    ctx.drops,
    remainingNeed,
    Array.from(ctx.allowedQuests),
    ctx.mode,
  )
  const { allocatedSavings } = evaluateDeficitSavings(
    ctx,
    recipes,
    deficitCounts,
    residualCost,
    false,
  )
  return { residualCost, allocatedSavings }
}

// ponytail: at most 4 Stage1 solves; do not ban unless another solve can reallocate
const MAX_STAGE1_SOLVES = 4

type Stage1RetryResult = {
  deficitCounts: Map<string, number>
  residualCost: number
  allocatedSavings: Map<string, DeficitSaving>
}

const solveStage1WithRetries = (
  ctx: SolverContext,
  recipes: readonly EventCraftRecipe[],
): Stage1RetryResult => {
  const banned = new Set<string>()
  let deficitCounts = new Map(recipes.map((r) => [r.id, 0]))
  let residualCost = ctx.baselineCost
  let allocatedSavings = createZeroSavings(recipes)

  for (let i = 0; i < MAX_STAGE1_SOLVES; i++) {
    const stageCtx: SolverContext = {
      ...ctx,
      eligibleRecipeIds: new Set(
        recipes.filter((r) => !banned.has(r.id)).map((r) => r.id),
      ),
    }
    const solved = solveStage1(stageCtx)
    deficitCounts = new Map(
      recipes.map((r) => [r.id, solved.deficitCounts.get(r.id) ?? 0]),
    )
    if (!hasPositiveDeficit(deficitCounts)) {
      residualCost = ctx.baselineCost
      allocatedSavings = createZeroSavings(recipes)
      break
    }
    const remainingNeed = subtractCraftYieldsFromNeed(
      ctx.fullNeed,
      recipes,
      deficitCounts,
    )
    residualCost = continuousOptimalCost(
      ctx.drops,
      remainingNeed,
      Array.from(ctx.allowedQuests),
      ctx.mode,
    )
    const canRetry = i + 1 < MAX_STAGE1_SOLVES
    const evaluated = evaluateDeficitSavings(
      ctx,
      recipes,
      deficitCounts,
      residualCost,
      canRetry,
    )
    allocatedSavings = evaluated.allocatedSavings
    if (!evaluated.firstZeroSaving || !canRetry) break
    banned.add(evaluated.firstZeroSaving.id)
  }

  return { deficitCounts, residualCost, allocatedSavings }
}

export const executeSolveStages = (
  ctx: SolverContext,
  ownedIngredients: IngredientCounts,
  singleItemBaseValues: Map<string, number>,
  recipes: readonly EventCraftRecipe[],
  exhaust: boolean,
) => {
  let { deficitCounts, residualCost, allocatedSavings } =
    solveStage1WithRetries(ctx, recipes)
  const pruned = dropDeficitsThatDoNotReduceResidual(
    recipes,
    deficitCounts,
    allocatedSavings,
  )
  if (pruned.dropped) {
    deficitCounts = pruned.counts
    const reevaluated = evaluateDeficitPlan(ctx, deficitCounts, recipes)
    residualCost = reevaluated.residualCost
    allocatedSavings = reevaluated.allocatedSavings
  }
  const remaining = calculateRemainingIngredients(
    ownedIngredients,
    deficitCounts,
    recipes,
  )
  const surplusCounts = computeSurplusCounts(
    exhaust,
    remaining,
    singleItemBaseValues,
    recipes,
  )
  const allocated = buildAllocations(
    recipes,
    deficitCounts,
    surplusCounts,
    allocatedSavings,
    singleItemBaseValues,
    ctx.farmableNeed,
  )
  return { allocated, optimalCost: residualCost }
}

export const solveEventCraftAllocation = (
  drops: Drops,
  fullNeed: Record<string, number>,
  ownedIngredients: IngredientCounts,
  mode: DenominatorMode,
  questIds: string[],
  optionsOrExhaust: boolean | EventCraftSolverOptions = false,
): EventCraftSolverResult => {
  const exhaust =
    typeof optionsOrExhaust === 'boolean'
      ? optionsOrExhaust
      : (optionsOrExhaust.exhaustIngredients ?? false)
  const recipes =
    typeof optionsOrExhaust === 'object' && optionsOrExhaust.recipes
      ? optionsOrExhaust.recipes
      : EVENT_CRAFT_RECIPES_2026
  const providedBaseValues =
    typeof optionsOrExhaust === 'object'
      ? optionsOrExhaust.singleItemBaseValues
      : undefined

  const { ctx, singleItemBaseValues } = createSolverContext(
    drops,
    fullNeed,
    ownedIngredients,
    {
      mode,
      questIds,
      recipes,
      providedBaseValues,
    },
  )

  const { allocated, optimalCost } = executeSolveStages(
    ctx,
    ownedIngredients,
    singleItemBaseValues,
    recipes,
    exhaust,
  )

  return {
    allocations: allocated.allocations,
    totalCrafted: allocated.totalDeficitCrafted + allocated.totalSurplusCrafted,
    totalDeficitCrafted: allocated.totalDeficitCrafted,
    totalSurplusCrafted: allocated.totalSurplusCrafted,
    totalSaved: Math.max(0, ctx.baselineCost - optimalCost),
    totalSurplusValue: allocated.totalSurplusValue,
    spentIngredients: allocated.spentIngredients,
    leftoverIngredients: calculateLeftovers(
      ownedIngredients,
      allocated.spentIngredients,
    ),
    baselineCost: ctx.baselineCost,
    optimalCost,
  }
}
