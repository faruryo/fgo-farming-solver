import solver from 'javascript-lp-solver'
import {
  continuousOptimalCost,
  DenominatorMode,
} from '../material-selection-advisor'
import {
  EventCraftRecipe,
  getRecipeYields,
} from '../../data/event-craft-recipes'
import { subtractCraftYieldsFromNeed } from './lp-models'
import { EPSILON, type SolverContext } from './types'

const readCraftCounts = (
  recipes: readonly EventCraftRecipe[],
  result: Record<string, unknown>,
): Map<string, number> =>
  new Map(
    recipes.map((recipe) => {
      const value = Reflect.get(result, `craft_${recipe.id}`)
      return [
        recipe.id,
        typeof value === 'number' ? Math.max(0, Math.round(value)) : 0,
      ]
    }),
  )

const evenBurdenConstraints = (
  ctx: SolverContext,
  burdenCap?: number,
): solver.Model['constraints'] => {
  const constraints: solver.Model['constraints'] = {
    seafood: { max: Math.max(0, ctx.ownedIngredients.seafood ?? 0) },
    meat: { max: Math.max(0, ctx.ownedIngredients.meat ?? 0) },
    vegetable: { max: Math.max(0, ctx.ownedIngredients.vegetable ?? 0) },
  }
  for (const [itemId, count] of ctx.farmableNeed) {
    Reflect.set(constraints, `remain_${itemId}`, { min: count })
    Reflect.set(constraints, `burden_${itemId}`, { min: 0 })
  }
  if (burdenCap != null) {
    Reflect.set(constraints, 'maxBurden', { max: burdenCap + EPSILON })
  }
  return constraints
}

const addEvenBurdenRecipeVars = (
  model: solver.Model,
  ints: Record<string, number>,
  ctx: SolverContext,
  tieBreak: boolean,
) => {
  for (const recipe of ctx.recipes) {
    const yields = getRecipeYields(recipe, ctx.recipes)
    if (
      !Object.entries(yields).some(
        ([itemId, count]) => count > 0 && ctx.farmableNeed.has(itemId),
      )
    ) {
      continue
    }
    const name = `craft_${recipe.id}`
    const variable: Record<string, number> = {
      seafood: recipe.costs.seafood,
      meat: recipe.costs.meat,
      vegetable: recipe.costs.vegetable,
      ...(tieBreak
        ? {
            totalIngredients:
              recipe.costs.seafood + recipe.costs.meat + recipe.costs.vegetable,
          }
        : {}),
    }
    for (const [itemId, count] of Object.entries(yields)) {
      if (count > 0 && ctx.farmableNeed.has(itemId)) {
        Reflect.set(variable, `remain_${itemId}`, count)
      }
    }
    Reflect.set(model.variables, name, variable)
    Reflect.set(ints, name, 1)
  }
}

const buildEvenBurdenModel = (
  ctx: SolverContext,
  unitCosts: Map<string, number>,
  tieBreak: boolean,
  burdenCap?: number,
): solver.Model => {
  const ints: Record<string, number> = {}
  const model: solver.Model = {
    optimize: tieBreak ? 'totalIngredients' : 'maxBurden',
    opType: 'min',
    constraints: evenBurdenConstraints(ctx, burdenCap),
    variables: {},
    ints,
  }
  for (const itemId of ctx.farmableNeed.keys()) {
    Reflect.set(model.variables, `remaining_${itemId}`, {
      [`remain_${itemId}`]: 1,
      [`burden_${itemId}`]: -(unitCosts.get(itemId) ?? 0),
    })
  }
  const maxBurden: Record<string, number> = { maxBurden: 1 }
  for (const itemId of ctx.farmableNeed.keys()) {
    Reflect.set(maxBurden, `burden_${itemId}`, 1)
  }
  Reflect.set(model.variables, 'burden', maxBurden)
  addEvenBurdenRecipeVars(model, ints, ctx, tieBreak)
  return model
}

export const solveEvenBurden = (
  ctx: SolverContext,
  unitCosts: Map<string, number>,
): Map<string, number> => {
  const zero = new Map(ctx.recipes.map((recipe) => [recipe.id, 0]))
  if (
    ctx.farmableNeed.size === 0 ||
    !Object.values(ctx.ownedIngredients).some((count) => (count ?? 0) > 0)
  ) {
    return zero
  }
  const first = solver.Solve(buildEvenBurdenModel(ctx, unitCosts, false))
  if (!first.feasible) return zero
  const burden = typeof first.result === 'number' ? first.result : 0
  const second = solver.Solve(
    buildEvenBurdenModel(ctx, unitCosts, true, burden),
  )
  return readCraftCounts(ctx.recipes, second.feasible ? second : first)
}

export const evaluateResidualCost = (
  ctx: SolverContext,
  recipes: readonly EventCraftRecipe[],
  counts: Map<string, number>,
  mode: DenominatorMode,
): number =>
  continuousOptimalCost(
    ctx.drops,
    subtractCraftYieldsFromNeed(ctx.fullNeed, recipes, counts),
    Array.from(ctx.allowedQuests),
    mode,
  )

const evaluateBurden = (
  fullNeed: Record<string, number>,
  recipes: readonly EventCraftRecipe[],
  counts: Map<string, number>,
  unitCosts: Map<string, number>,
): number => {
  const remaining = subtractCraftYieldsFromNeed(fullNeed, recipes, counts)
  let burden = 0
  for (const [itemId, cost] of unitCosts) {
    burden = Math.max(
      burden,
      ((Reflect.get(remaining, itemId) as number | undefined) ?? 0) * cost,
    )
  }
  return burden
}

export const classifyByBurden = (
  ctx: SolverContext,
  counts: Map<string, number>,
  unitCosts: Map<string, number>,
) => {
  const deficit = new Map<string, number>()
  const surplus = new Map<string, number>()
  const savings = new Map<string, { totalSaved: number; unitSaved: number }>()
  const working = new Map(counts)
  const target = evaluateBurden(ctx.fullNeed, ctx.recipes, counts, unitCosts)
  for (const recipe of ctx.recipes) {
    const count = counts.get(recipe.id) ?? 0
    const without = new Map(working)
    without.set(recipe.id, 0)
    const saved = Math.max(
      0,
      evaluateBurden(ctx.fullNeed, ctx.recipes, without, unitCosts) - target,
    )
    const useful = saved > EPSILON ? count : 0
    working.set(recipe.id, useful)
    deficit.set(recipe.id, useful)
    surplus.set(recipe.id, count - useful)
    savings.set(recipe.id, {
      totalSaved: saved,
      unitSaved: useful > 0 ? saved / useful : 0,
    })
  }
  return { deficit, surplus, savings }
}
