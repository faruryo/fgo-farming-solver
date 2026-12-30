import { Item } from '../../../interfaces/atlas-academy'
import { Drops } from '../../../lib/get-drops'
import { getItemIconUrl } from '../../../lib/get-item-icon-url'
import type { EventCraftPatternId } from '../../../lib/event-craft-advisor'
import type {
  IngredientCounts,
  IngredientType,
  RecipeMaterialRarity,
} from '../../../data/event-craft-recipes'

export type EventCraftAdvisorProps = {
  items?: Item[]
  fullNeed: Record<string, number>
  stockEnabled?: boolean
}

export type EventCraftAdvisorConfig = {
  ingredients: IngredientCounts
  planPattern: EventCraftPatternId
}

export const DEFAULT_EVENT_CRAFT_CONFIG: EventCraftAdvisorConfig = {
  ingredients: { seafood: 0, meat: 0, vegetable: 0 },
  planPattern: 'runs',
}

export const INGREDIENT_COMMIT_DELAY_MS = 3000

export const clampIngredientCount = (count: number) =>
  Math.max(0, Math.floor(Number.isFinite(count) ? count : 0))

export const sameIngredientCounts = (
  a: IngredientCounts,
  b: IngredientCounts,
) =>
  a.seafood === b.seafood && a.meat === b.meat && a.vegetable === b.vegetable

const PATTERN_IDS: readonly EventCraftPatternId[] = [
  'runs',
  'ap',
  'even-turn',
  'even-ap',
]

const isPatternId = (value: unknown): value is EventCraftPatternId =>
  typeof value === 'string' &&
  (PATTERN_IDS as readonly string[]).includes(value)

export const migrateEventCraftConfig = (
  raw: unknown,
): EventCraftAdvisorConfig => {
  const value =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const ingredients =
    value.ingredients && typeof value.ingredients === 'object'
      ? (value.ingredients as IngredientCounts)
      : DEFAULT_EVENT_CRAFT_CONFIG.ingredients
  if (value.planPattern === 'exhaust') {
    return { ingredients, planPattern: 'runs' }
  }
  if (isPatternId(value.planPattern)) {
    return { ingredients, planPattern: value.planPattern }
  }
  return { ingredients, planPattern: 'runs' }
}

export const ingredientCount = (
  ingredients: IngredientCounts,
  type: IngredientType,
) => {
  if (type === 'seafood') return ingredients.seafood ?? 0
  if (type === 'meat') return ingredients.meat ?? 0
  return ingredients.vegetable ?? 0
}

export const patternNameArgs = (id: EventCraftPatternId): [string, string] => {
  if (id === 'ap') return ['event-craft-pattern-ap', 'APを減らす']
  if (id === 'even-turn')
    return ['event-craft-pattern-even-turn', '満遍なく（周回）']
  if (id === 'even-ap') return ['event-craft-pattern-even-ap', '満遍なく（AP）']
  return ['event-craft-pattern-runs', '周回を減らす']
}

export const fmt = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toFixed(1)

export const getItemIcon = (
  catItem?: Item,
  dropItem?: Drops['items'][number],
  targetAtlasId?: number,
): string | null => {
  if (catItem?.icon) return getItemIconUrl(catItem.icon)
  if (dropItem?.icon) return getItemIconUrl(dropItem.icon)
  if (targetAtlasId) return getItemIconUrl(String(targetAtlasId))
  return null
}

const RARITY_FALLBACK: Record<RecipeMaterialRarity, string> = {
  bronze: '銅',
  silver: '銀',
  gold: '金',
}

export const RARITY_ORDER: readonly RecipeMaterialRarity[] = [
  'bronze',
  'silver',
  'gold',
]

export const rarityFallbackLabel = (rarity: RecipeMaterialRarity): string => {
  if (rarity === 'silver') return RARITY_FALLBACK.silver
  if (rarity === 'gold') return RARITY_FALLBACK.gold
  return RARITY_FALLBACK.bronze
}
