import solver from 'javascript-lp-solver'
import { Drops } from '../get-drops'
import {
  EventCraftRecipe,
  IngredientCounts,
  getRecipeYields,
} from '../../data/event-craft-recipes'
import { EPSILON, type SolverContext } from './types'

export const extractFarmableNeed = (
  fullNeed: Record<string, number>,
  itemsWithDropData: Set<string>,
): Map<string, number> => {
  const farmable = new Map<string, number>()
  for (const [itemId, count] of Object.entries(fullNeed)) {
    if (count > 0 && itemsWithDropData.has(itemId)) {
      farmable.set(itemId, count)
    }
  }
  return farmable
}

export const getRecipeYieldTargets = (
  recipes: readonly EventCraftRecipe[],
): Set<string> => {
  const targets = new Set<string>()
  for (const recipe of recipes) {
    for (const [shortId, y] of Object.entries(
      getRecipeYields(recipe, recipes),
    )) {
      if (y > 0) targets.add(shortId)
    }
  }
  return targets
}

const findRelevantQuestIds = (
  drops: Drops,
  allowedQuests: Set<string>,
  farmableNeed: Map<string, number>,
): Set<string> => {
  const relevant = new Set<string>()
  for (const dr of drops.drop_rates) {
    if (
      dr.drop_rate > 0 &&
      farmableNeed.has(dr.item_id) &&
      allowedQuests.has(dr.quest_id)
    ) {
      relevant.add(dr.quest_id)
    }
  }
  return relevant
}

const populateQuestVars = (
  model: solver.Model,
  ctx: SolverContext,
  isTieBreak: boolean,
) => {
  const relevantQuestIds = findRelevantQuestIds(
    ctx.drops,
    ctx.allowedQuests,
    ctx.farmableNeed,
  )
  for (const q of ctx.drops.quests) {
    if (!relevantQuestIds.has(q.id)) continue
    const qVars: Record<string, number> = {
      totalCost: ctx.mode === 'turn' ? 1 : q.ap,
    }
    if (isTieBreak) qVars.totalIngredients = 0
    Reflect.set(model.variables, `quest_${q.id}`, qVars)
  }

  for (const dr of ctx.drops.drop_rates) {
    const qVar = Reflect.get(model.variables, `quest_${dr.quest_id}`) as
      | Record<string, number>
      | undefined
    if (dr.drop_rate > 0 && ctx.farmableNeed.has(dr.item_id) && qVar) {
      Reflect.set(qVar, `item_${dr.item_id}`, dr.drop_rate)
    }
  }
}

const populateCraftVars = (
  model: solver.Model,
  ints: Record<string, number>,
  ctx: SolverContext,
  isTieBreak: boolean,
) => {
  for (const recipe of ctx.recipes) {
    if (ctx.eligibleRecipeIds && !ctx.eligibleRecipeIds.has(recipe.id)) continue
    const yields = getRecipeYields(recipe, ctx.recipes)
    const helpsDeficit = Object.entries(yields).some(
      ([shortId, y]) => y > 0 && (ctx.farmableNeed.get(shortId) ?? 0) > 0,
    )
    if (!helpsDeficit) continue
    const varName = `craft_${recipe.id}`
    const totalIng =
      recipe.costs.seafood + recipe.costs.meat + recipe.costs.vegetable
    const craftVars: Record<string, number> = {
      totalCost: 0,
      seafood: recipe.costs.seafood,
      meat: recipe.costs.meat,
      vegetable: recipe.costs.vegetable,
      ...(isTieBreak ? { totalIngredients: totalIng } : {}),
    }
    for (const [shortId, y] of Object.entries(yields)) {
      if (y > 0) Reflect.set(craftVars, `item_${shortId}`, y)
    }
    Reflect.set(model.variables, varName, craftVars)
    Reflect.set(ints, varName, 1)
  }
}

const populateStage1Vars = (
  model: solver.Model,
  ints: Record<string, number>,
  ctx: SolverContext,
  isTieBreak: boolean,
) => {
  populateQuestVars(model, ctx, isTieBreak)
  populateCraftVars(model, ints, ctx, isTieBreak)
}

const initStage1Model = (
  ctx: SolverContext,
  optimize: string,
  costCap?: number,
): { model: solver.Model; ints: Record<string, number> } => {
  const ints: Record<string, number> = {}
  const constraints: solver.Model['constraints'] = {
    seafood: { max: Math.max(0, ctx.ownedIngredients.seafood ?? 0) },
    meat: { max: Math.max(0, ctx.ownedIngredients.meat ?? 0) },
    vegetable: { max: Math.max(0, ctx.ownedIngredients.vegetable ?? 0) },
  }
  if (costCap != null) {
    Reflect.set(constraints, 'totalCost', { max: costCap + EPSILON })
  }
  for (const [itemId, count] of ctx.farmableNeed.entries()) {
    Reflect.set(constraints, `item_${itemId}`, { min: count })
  }
  const model: solver.Model = {
    optimize,
    opType: 'min',
    constraints,
    variables: {},
    ints,
  }
  return { model, ints }
}

const buildStage1aModel = (ctx: SolverContext): solver.Model => {
  const { model, ints } = initStage1Model(ctx, 'totalCost')
  populateStage1Vars(model, ints, ctx, false)
  return model
}

const buildStage1bModel = (
  ctx: SolverContext,
  optCost1a: number,
): solver.Model => {
  const { model, ints } = initStage1Model(ctx, 'totalIngredients', optCost1a)
  populateStage1Vars(model, ints, ctx, true)
  return model
}

export const solveStage1 = (ctx: SolverContext) => {
  const deficitCounts = new Map<string, number>()
  for (const r of ctx.recipes) deficitCounts.set(r.id, 0)

  const hasDeficits = ctx.farmableNeed.size > 0
  const hasIngredients = Object.values(ctx.ownedIngredients).some(
    (c) => (c ?? 0) > 0,
  )
  if (
    !hasDeficits ||
    !hasIngredients ||
    !Number.isFinite(ctx.baselineCost) ||
    ctx.baselineCost <= 0
  ) {
    return { deficitCounts, optimalCost: ctx.baselineCost }
  }

  const model1a = buildStage1aModel(ctx)
  const res1a = solver.Solve(model1a)
  const optCost1a =
    res1a.feasible && typeof res1a.result === 'number'
      ? res1a.result
      : ctx.baselineCost

  if (optCost1a >= ctx.baselineCost - EPSILON) {
    return { deficitCounts, optimalCost: ctx.baselineCost }
  }

  const model1b = buildStage1bModel(ctx, optCost1a)
  const res1b = solver.Solve(model1b)
  const targetRes = res1b.feasible ? res1b : res1a
  for (const recipe of ctx.recipes) {
    const varName = `craft_${recipe.id}`
    const rawVal = Reflect.get(targetRes, varName)
    const count =
      typeof rawVal === 'number' ? Math.max(0, Math.round(rawVal)) : 0
    deficitCounts.set(recipe.id, count)
  }
  return { deficitCounts, optimalCost: optCost1a }
}

export const calculateRemainingIngredients = (
  ownedIngredients: IngredientCounts,
  deficitCounts: Map<string, number>,
  recipes: readonly EventCraftRecipe[],
): IngredientCounts => {
  const remaining: IngredientCounts = {
    seafood: Math.max(0, ownedIngredients.seafood ?? 0),
    meat: Math.max(0, ownedIngredients.meat ?? 0),
    vegetable: Math.max(0, ownedIngredients.vegetable ?? 0),
  }
  for (const recipe of recipes) {
    const count = deficitCounts.get(recipe.id) ?? 0
    remaining.seafood -= recipe.costs.seafood * count
    remaining.meat -= recipe.costs.meat * count
    remaining.vegetable -= recipe.costs.vegetable * count
  }
  return {
    seafood: Math.max(0, remaining.seafood),
    meat: Math.max(0, remaining.meat),
    vegetable: Math.max(0, remaining.vegetable),
  }
}

const buildStage2bModel = (
  remainingIngredients: IngredientCounts,
  singleItemBaseValues: Map<string, number>,
  recipes: readonly EventCraftRecipe[],
  maxSurplusVal: number,
): solver.Model => {
  const ints: Record<string, number> = {}
  const model: solver.Model = {
    optimize: 'totalIngredientsSpent',
    opType: 'max',
    constraints: {
      seafood: { max: remainingIngredients.seafood },
      meat: { max: remainingIngredients.meat },
      vegetable: { max: remainingIngredients.vegetable },
      totalSurplusValue: { min: Math.max(0, maxSurplusVal - EPSILON) },
    },
    variables: {},
    ints,
  }

  for (const recipe of recipes) {
    const varName = `surplus_${recipe.id}`
    const baseVal = singleItemBaseValues.get(recipe.id) ?? 0
    const totalIng =
      recipe.costs.seafood + recipe.costs.meat + recipe.costs.vegetable
    Reflect.set(model.variables, varName, {
      totalSurplusValue: baseVal,
      totalIngredientsSpent: totalIng,
      seafood: recipe.costs.seafood,
      meat: recipe.costs.meat,
      vegetable: recipe.costs.vegetable,
    })
    Reflect.set(ints, varName, 1)
  }

  return model
}

export const solveStage2 = (
  remainingIngredients: IngredientCounts,
  singleItemBaseValues: Map<string, number>,
  recipes: readonly EventCraftRecipe[],
): Map<string, number> => {
  const surplusCounts = new Map<string, number>()
  for (const r of recipes) surplusCounts.set(r.id, 0)

  const ints2a: Record<string, number> = {}
  const model2a: solver.Model = {
    optimize: 'totalSurplusValue',
    opType: 'max',
    constraints: {
      seafood: { max: remainingIngredients.seafood },
      meat: { max: remainingIngredients.meat },
      vegetable: { max: remainingIngredients.vegetable },
    },
    variables: {},
    ints: ints2a,
  }

  for (const recipe of recipes) {
    const varName = `surplus_${recipe.id}`
    const baseVal = singleItemBaseValues.get(recipe.id) ?? 0
    Reflect.set(model2a.variables, varName, {
      totalSurplusValue: baseVal,
      seafood: recipe.costs.seafood,
      meat: recipe.costs.meat,
      vegetable: recipe.costs.vegetable,
    })
    Reflect.set(ints2a, varName, 1)
  }

  const res2a = solver.Solve(model2a)
  const maxSurplusVal =
    res2a.feasible && typeof res2a.result === 'number' ? res2a.result : 0
  if (maxSurplusVal <= 0) return surplusCounts

  const model2b = buildStage2bModel(
    remainingIngredients,
    singleItemBaseValues,
    recipes,
    maxSurplusVal,
  )
  const res2b = solver.Solve(model2b)
  const targetRes = res2b.feasible ? res2b : res2a
  for (const recipe of recipes) {
    const varName = `surplus_${recipe.id}`
    const rawVal = Reflect.get(targetRes, varName)
    const count =
      typeof rawVal === 'number' ? Math.max(0, Math.round(rawVal)) : 0
    surplusCounts.set(recipe.id, count)
  }
  return surplusCounts
}

export const subtractCraftYieldsFromNeed = (
  fullNeed: Record<string, number>,
  recipes: readonly EventCraftRecipe[],
  counts: Map<string, number>,
  excludeRecipeId?: string,
): Record<string, number> => {
  const next: Record<string, number> = { ...fullNeed }
  for (const recipe of recipes) {
    if (recipe.id === excludeRecipeId) continue
    const count = counts.get(recipe.id) ?? 0
    if (count <= 0) continue
    for (const [shortId, y] of Object.entries(
      getRecipeYields(recipe, recipes),
    )) {
      if (y <= 0) continue
      const cur = (Reflect.get(next, shortId) as number | undefined) ?? 0
      Reflect.set(next, shortId, Math.max(0, cur - count * y))
    }
  }
  return next
}

export const calculateLeftovers = (
  owned: IngredientCounts,
  spent: IngredientCounts,
): IngredientCounts => ({
  seafood: Math.max(0, (owned.seafood ?? 0) - spent.seafood),
  meat: Math.max(0, (owned.meat ?? 0) - spent.meat),
  vegetable: Math.max(0, (owned.vegetable ?? 0) - spent.vegetable),
})
