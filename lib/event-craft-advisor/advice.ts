import { DenominatorMode } from '../material-selection-advisor'
import { IngredientCounts } from '../../data/event-craft-recipes'
import {
  fmt,
  type AdviceTranslator,
  type CraftAllocationItem,
  type EventCraftSolverResult,
} from './types'

const compareDeficitAllocation = (
  a: CraftAllocationItem,
  b: CraftAllocationItem,
) => {
  if (a.unitSaved !== b.unitSaved) return a.unitSaved - b.unitSaved
  if (a.deficitSaved !== b.deficitSaved) return a.deficitSaved - b.deficitSaved
  return a.deficitCount - b.deficitCount
}

const compareSurplusAllocation = (
  a: CraftAllocationItem,
  b: CraftAllocationItem,
) => {
  const unitSurplusA = a.surplusCount > 0 ? a.surplusValue / a.surplusCount : 0
  const unitSurplusB = b.surplusCount > 0 ? b.surplusValue / b.surplusCount : 0
  if (unitSurplusA !== unitSurplusB) return unitSurplusA - unitSurplusB
  if (a.surplusValue !== b.surplusValue) return a.surplusValue - b.surplusValue
  return a.surplusCount - b.surplusCount
}

const findTopAllocation = (allocations: CraftAllocationItem[]) => {
  const deficitTop = allocations
    .filter((a) => a.deficitCount > 0)
    .reduce<CraftAllocationItem | null>(
      (best, a) =>
        best == null || compareDeficitAllocation(a, best) > 0 ? a : best,
      null,
    )
  const surplusTop = allocations
    .filter((a) => a.surplusCount > 0)
    .reduce<CraftAllocationItem | null>(
      (best, a) =>
        best == null || compareSurplusAllocation(a, best) > 0 ? a : best,
      null,
    )
  const top = deficitTop ?? surplusTop
  let topCount = 0
  if (top) {
    topCount = deficitTop ? top.deficitCount : top.surplusCount
  }
  return { top, topCount, deficitTop }
}

const defaultAdviceTranslator: AdviceTranslator = (
  _key,
  defaultVal,
  options,
) => {
  if (!options) return defaultVal
  let res = defaultVal
  for (const [k, v] of Object.entries(options)) {
    res = res.replaceAll(`{{${k}}}`, String(v))
  }
  return res
}

const buildAdviceEffectText = (
  result: EventCraftSolverResult,
  mode: DenominatorMode,
  deficitTop: CraftAllocationItem | null,
  t: AdviceTranslator,
): string => {
  const u = mode === 'ap' ? t('unit-ap', 'AP') : t('unit-runs-full', '周回')
  const modeTail =
    mode === 'ap'
      ? t('event-craft-advice-ap-tail', 'りんごや石の温存に最適な配分です。')
      : t(
          'event-craft-advice-turn-tail',
          'リアルの周回時間を最小化する配分です。',
        )

  let effectText = ''
  if (result.totalSaved > 0) {
    effectText = t(
      'event-craft-advice-saved',
      'この配分により、フリクエ周回から合計 約 {{amount}} {{unit}} を削減できます。{{tail}}',
      { amount: fmt(result.totalSaved), unit: u, tail: modeTail },
    )
  } else if (result.totalSurplusValue > 0) {
    effectText = t(
      'event-craft-advice-surplus-only',
      '余剰食材を使い切り、合計 約 +{{amount}} {{unit}} 相当の素材を獲得できます。',
      { amount: fmt(result.totalSurplusValue), unit: u },
    )
  }

  const surplusList = result.allocations.filter((a) => a.surplusCount > 0)
  const surplusNote =
    result.totalSaved > 0 && surplusList.length > 0
      ? t(
          'event-craft-advice-surplus-note',
          ' また余った食材で「{{dishes}}」を作成し、+約 {{amount}} {{unit}} 相当の素材を追加獲得できます。',
          {
            dishes: surplusList
              .map((a) => t(`recipe-${a.recipe.id}`, a.recipe.name))
              .join('・'),
            amount: fmt(result.totalSurplusValue),
            unit: u,
          },
        )
      : ''

  return `${effectText}${surplusNote}`.trim()
}

const buildAdviceHeadList = (
  allocations: CraftAllocationItem[],
  t: AdviceTranslator,
): string => {
  const items = allocations
    .filter((a) => a.totalCount > 0)
    .sort(
      (a, b) =>
        b.deficitSaved + b.surplusValue - (a.deficitSaved + a.surplusValue),
    )
  if (items.length === 0) return ''
  const itemsText = items
    .map((a) =>
      t('event-craft-advice-item-format', '{{name}}{{count}}個', {
        name: t(`recipe-${a.recipe.id}`, a.recipe.name),
        count: a.totalCount,
      }),
    )
    .join('、')
  return t(
    'event-craft-advice-head-list',
    '{{items}}を作成するのが最も効率的です、先輩。',
    { items: itemsText },
  )
}

export const generateCraftAdvice = (
  result: EventCraftSolverResult,
  ownedIngredients: IngredientCounts,
  mode: DenominatorMode,
  exhaustIngredientsOrTranslator?: boolean | AdviceTranslator,
  optionalTranslator?: AdviceTranslator,
): string => {
  const t =
    typeof exhaustIngredientsOrTranslator === 'function'
      ? exhaustIngredientsOrTranslator
      : (optionalTranslator ?? defaultAdviceTranslator)
  const totalOwned =
    (ownedIngredients.seafood ?? 0) +
    (ownedIngredients.meat ?? 0) +
    (ownedIngredients.vegetable ?? 0)

  if (totalOwned <= 0) {
    return t(
      'event-craft-advice-prompt',
      '指令を確認します、先輩。お持ちのイベント食材数（海鮮・お肉・野菜）を入力してください。育成不足素材とフリクエ効率から、最も効率的なクラフトの配分を算出します。',
    )
  }

  if (result.totalCrafted === 0) {
    if (result.baselineCost <= 0) {
      return t(
        'event-craft-advice-no-shortage',
        '現在、不足している対象素材がありません、先輩。',
      )
    }
    const canCraftAny = result.allocations.some(
      (a) =>
        a.recipe.costs.seafood <= (ownedIngredients.seafood ?? 0) &&
        a.recipe.costs.meat <= (ownedIngredients.meat ?? 0) &&
        a.recipe.costs.vegetable <= (ownedIngredients.vegetable ?? 0),
    )
    if (canCraftAny) {
      return t(
        'event-craft-advice-no-saving',
        'この配分では周回削減効果がありません、先輩。',
      )
    }
    return t(
      'event-craft-advice-cannot-craft',
      '手持ちの食材数では料理を作成できないようです、先輩。もう少しフリクエで食材を集めてみましょう。',
    )
  }

  const { deficitTop } = findTopAllocation(result.allocations)
  const head = buildAdviceHeadList(result.allocations, t)

  const effect = buildAdviceEffectText(result, mode, deficitTop, t)
  return `${head} ${effect}`.trim()
}
