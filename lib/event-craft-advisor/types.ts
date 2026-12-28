import { Drops } from '../get-drops'
import { DenominatorMode } from '../material-selection-advisor'
import {
  EventCraftRecipe,
  IngredientCounts,
} from '../../data/event-craft-recipes'

export type CraftAllocationItem = {
  recipe: EventCraftRecipe
  deficitCount: number
  surplusCount: number
  totalCount: number
  unitSaved: number
  deficitSaved: number
  surplusValue: number
  spentIngredients: IngredientCounts
  deficitNeed: number
}

export type EventCraftSolverResult = {
  allocations: CraftAllocationItem[]
  totalCrafted: number
  totalDeficitCrafted: number
  totalSurplusCrafted: number
  totalSaved: number
  totalSurplusValue: number
  spentIngredients: IngredientCounts
  leftoverIngredients: IngredientCounts
  baselineCost: number
  optimalCost: number
}

export type EventCraftSolverOptions = {
  exhaustIngredients?: boolean
  recipes?: readonly EventCraftRecipe[]
  singleItemBaseValues?: Map<string, number>
}

export type EventCraftPatternId = 'runs' | 'ap' | 'even-turn' | 'even-ap'

export type EventCraftPatternMetric = 'turn' | 'ap'

export type EventCraftPatternResult = {
  id: EventCraftPatternId
  metric: EventCraftPatternMetric
  allocations: CraftAllocationItem[]
  totalCrafted: number
  totalDeficitCrafted: number
  totalSurplusCrafted: number
  totalSaved: number
  totalSurplusValue: number
  spentIngredients: IngredientCounts
  leftoverIngredients: IngredientCounts
  residualTurnCost: number
  residualApCost: number
  baselineTurnCost: number
  baselineApCost: number
}

export type EventCraftPlanPattern = EventCraftPatternResult & {
  aliasOf: EventCraftPatternId[]
}

export type EventCraftPlanResult = {
  patterns: EventCraftPlanPattern[]
  absorbedInto: Partial<Record<EventCraftPatternId, EventCraftPatternId>>
}

export type EventCraftPlanOptions = {
  recipes?: readonly EventCraftRecipe[]
}

export type SingleItemBaseValuesOptions = {
  recipes?: readonly EventCraftRecipe[]
  itemsWithDropData?: Set<string>
}

export type AdviceTranslator = (
  key: string,
  defaultValue: string,
  options?: Record<string, unknown>,
) => string

export type SolverContext = {
  drops: Drops
  fullNeed: Record<string, number>
  farmableNeed: Map<string, number>
  ownedIngredients: IngredientCounts
  mode: DenominatorMode
  allowedQuests: Set<string>
  recipes: readonly EventCraftRecipe[]
  baselineCost: number
  itemsWithDropData: Set<string>
  eligibleRecipeIds?: Set<string>
}

export type DeficitSaving = { totalSaved: number; unitSaved: number }

export const EPSILON = 1e-6

export const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
