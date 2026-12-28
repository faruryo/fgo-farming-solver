import { Drops } from '../get-drops'
import {
  continuousOptimalCost,
  DenominatorMode,
} from '../material-selection-advisor'
import {
  EVENT_CRAFT_RECIPES_2026,
  getRecipeYields,
} from '../../data/event-craft-recipes'
import type { SingleItemBaseValuesOptions } from './types'

const baseValuesCache = new WeakMap<Drops, Map<string, Map<string, number>>>()
const singleItemUnitCostCache = new WeakMap<
  Drops,
  Map<string, Map<string, number>>
>()

const buildSortedQuestKey = (questIds: string[]): string =>
  questIds
    .slice()
    .sort((a, b) => a.localeCompare(b))
    .join(',')

const getSingleItemCostMap = (
  drops: Drops,
  mode: DenominatorMode,
  questKey: string,
): Map<string, number> => {
  let dropsCache = singleItemUnitCostCache.get(drops)
  if (!dropsCache) {
    dropsCache = new Map()
    singleItemUnitCostCache.set(drops, dropsCache)
  }
  const modeQuestKey = `${mode}:${questKey}`
  let itemCosts = dropsCache.get(modeQuestKey)
  if (!itemCosts) {
    itemCosts = new Map()
    dropsCache.set(modeQuestKey, itemCosts)
  }
  return itemCosts
}

const getCachedSingleItemUnitCost = (
  drops: Drops,
  questIds: string[],
  mode: DenominatorMode,
  itemId: string,
  itemsWithDropData: Set<string>,
  itemCostMap: Map<string, number>,
): number => {
  if (!itemsWithDropData.has(itemId)) return 0
  const cachedIsolated = itemCostMap.get(itemId)
  if (cachedIsolated != null) return cachedIsolated
  const needMap: Record<string, number> = {}
  Reflect.set(needMap, itemId, 1)
  const singleCost = continuousOptimalCost(drops, needMap, questIds, mode)
  const value = Number.isFinite(singleCost) ? singleCost : 0
  itemCostMap.set(itemId, value)
  return value
}

export const computeSingleItemBaseValues = (
  drops: Drops,
  questIds: string[],
  mode: DenominatorMode,
  options?: SingleItemBaseValuesOptions,
): Map<string, number> => {
  const recipes = options?.recipes ?? EVENT_CRAFT_RECIPES_2026
  const questKey = buildSortedQuestKey(questIds)
  const recipeKey = recipes
    .map((r) => {
      const yields = getRecipeYields(r, recipes)
      const yieldKey = Object.keys(yields)
        .sort((a, b) => a.localeCompare(b))
        .map((id) => `${id}:${Number(Reflect.get(yields, id) ?? 0)}`)
        .join('|')
      return `${r.id}:{${yieldKey}}`
    })
    .join(',')
  const cacheKey = `${mode}:${questKey}:${recipeKey}`

  let dropsCache = baseValuesCache.get(drops)
  if (!dropsCache) {
    dropsCache = new Map()
    baseValuesCache.set(drops, dropsCache)
  }

  const cached = dropsCache.get(cacheKey)
  if (cached) return cached

  const dropDataSet =
    options?.itemsWithDropData ??
    new Set(drops.drop_rates.map((dr) => dr.item_id))
  const itemCostMap = getSingleItemCostMap(drops, mode, questKey)

  const values = new Map<string, number>()
  for (const recipe of recipes) {
    const yields = getRecipeYields(recipe, recipes)
    let basket = 0
    for (const [shortId, y] of Object.entries(yields)) {
      if (y > 0) {
        basket +=
          getCachedSingleItemUnitCost(
            drops,
            questIds,
            mode,
            shortId,
            dropDataSet,
            itemCostMap,
          ) * y
      }
    }
    values.set(recipe.id, basket)
  }
  dropsCache.set(cacheKey, values)
  return values
}

export const computeSingleItemUnitCosts = (
  drops: Drops,
  questIds: string[],
  mode: DenominatorMode,
  itemIds: Iterable<string>,
  itemsWithDropData: Set<string>,
): Map<string, number> => {
  const itemCostMap = getSingleItemCostMap(
    drops,
    mode,
    buildSortedQuestKey(questIds),
  )
  const costs = new Map<string, number>()
  for (const itemId of itemIds) {
    costs.set(
      itemId,
      getCachedSingleItemUnitCost(
        drops,
        questIds,
        mode,
        itemId,
        itemsWithDropData,
        itemCostMap,
      ),
    )
  }
  return costs
}
