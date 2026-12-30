'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocalStorage } from '../../../hooks/use-local-storage'
import { Drops } from '../../../lib/get-drops'
import type { EventCraftAllocationWorkerRequest } from '../../../lib/event-craft-allocation.worker'
import {
  computeEventCraftPlan,
  generateCraftAdvice,
  resolveVisiblePatternId,
  CraftAllocationItem,
  EventCraftPatternId,
  EventCraftPlanPattern,
  EventCraftPlanResult,
  AdviceTranslator,
} from '../../../lib/event-craft-advisor'
import {
  applyEventCraftWorkerMessage,
  applyEventCraftWorkerTimeout,
  didEventCraftPlanOverallTimeout,
  emptyEventCraftPlanProgress,
  EventCraftPlanProgress,
  EventCraftWorkerMessage,
  isEventCraftPlanAwaitingFirstPattern,
} from '../../../lib/event-craft-plan-progress'
import {
  EVENT_CRAFT_RECIPES_2026,
  IngredientCounts,
  IngredientType,
} from '../../../data/event-craft-recipes'
import { STORAGE_KEYS } from '../../../lib/constants/storage-keys'
import {
  clampIngredientCount,
  DEFAULT_EVENT_CRAFT_CONFIG,
  EventCraftAdvisorConfig,
  INGREDIENT_COMMIT_DELAY_MS,
  migrateEventCraftConfig,
  sameIngredientCounts,
} from './types'

const EMPTY_PLAN_RESULT: EventCraftPlanResult = {
  patterns: [],
  absorbedInto: {},
}

export const sortAllocations = (allocations: CraftAllocationItem[]) =>
  [...allocations].sort((a, b) => {
    if (a.totalCount > 0 && b.totalCount === 0) return -1
    if (a.totalCount === 0 && b.totalCount > 0) return 1
    return b.deficitSaved + b.surplusValue - (a.deficitSaved + a.surplusValue)
  })

type AdviceResolutionParams = {
  isDataLoading: boolean
  isPlanLoading: boolean
  didPlanTimeout: boolean
  hasQuests: boolean
  selectedPattern: EventCraftPlanPattern | undefined
  ingredients: IngredientCounts
  t: AdviceTranslator
}

const resolveAdviceMessage = (params: AdviceResolutionParams) => {
  const {
    isDataLoading,
    isPlanLoading,
    didPlanTimeout,
    hasQuests,
    selectedPattern,
    ingredients,
    t,
  } = params
  if (isDataLoading) {
    return t('event-craft-loading', 'ドロップデータを読み込み中です、先輩...')
  }
  if (isPlanLoading) {
    return t(
      'event-craft-plan-computing',
      '最適な配分を計算しています、先輩...',
    )
  }
  if (didPlanTimeout) {
    return t(
      'event-craft-plan-timeout',
      '配分の計算が時間内に終わりませんでした、先輩。通信や端末の負荷を確認するか、時間をおいて再度お試しください。',
    )
  }
  if (!hasQuests || !selectedPattern) {
    return t(
      'event-craft-data-unavailable',
      'ドロップデータを取得できませんでした、先輩。通信環境を確認するか、時間をおいて再度お試しください。',
    )
  }
  const mode = selectedPattern.metric === 'ap' ? 'ap' : 'turn'
  return generateCraftAdvice(
    {
      ...selectedPattern,
      baselineCost:
        mode === 'ap'
          ? selectedPattern.baselineApCost
          : selectedPattern.baselineTurnCost,
      optimalCost:
        mode === 'ap'
          ? selectedPattern.residualApCost
          : selectedPattern.residualTurnCost,
    },
    ingredients,
    mode,
    (k, d, o) => t(k, d, o),
  )
}

const WORKER_HARD_TIMEOUT_MS = 10000

const spawnEventCraftAllocationWorker = (
  request: EventCraftAllocationWorkerRequest,
  onProgress: (progress: EventCraftPlanProgress) => void,
): (() => void) => {
  let settled = false
  let progress = emptyEventCraftPlanProgress()
  const worker = new Worker(
    new URL('../../../lib/event-craft-allocation.worker', import.meta.url),
  )

  const finish = (next: EventCraftPlanProgress) => {
    if (settled) return
    settled = true
    clearTimeout(hardTimeout)
    worker.terminate()
    onProgress(next)
  }
  const hardTimeout = setTimeout(
    () => finish(applyEventCraftWorkerTimeout(progress)),
    WORKER_HARD_TIMEOUT_MS,
  )

  worker.onmessage = (e: MessageEvent<EventCraftWorkerMessage>) => {
    if (settled) return
    progress = applyEventCraftWorkerMessage(progress, e.data)
    onProgress(progress)
    if (progress.done) finish(progress)
  }
  worker.onerror = () => finish(applyEventCraftWorkerTimeout(progress))
  worker.postMessage(request)

  return () => {
    settled = true
    clearTimeout(hardTimeout)
    worker.terminate()
  }
}

const useEventCraftWorkerResult = (
  enabled: boolean,
  request: EventCraftAllocationWorkerRequest | null,
  requestKey: string,
) => {
  const [settled, setSettled] = useState<{
    key: string
    progress: EventCraftPlanProgress
  } | null>(null)

  useEffect(() => {
    if (!enabled || request == null) return
    const key = requestKey
    return spawnEventCraftAllocationWorker(request, (progress) => {
      setSettled({ key, progress })
    })
  }, [enabled, request, requestKey])

  const progress =
    settled?.key === requestKey
      ? settled.progress
      : emptyEventCraftPlanProgress()
  const isPlanLoading =
    enabled &&
    (settled?.key !== requestKey ||
      isEventCraftPlanAwaitingFirstPattern(progress))
  const didPlanTimeout =
    settled?.key === requestKey && didEventCraftPlanOverallTimeout(progress)
  return {
    result: progress.plan,
    isPlanLoading,
    didPlanTimeout,
    pending:
      !progress.done && !progress.timedOut && progress.received.length > 0,
    timedOutPatternIds: progress.timedOutPatternIds,
  }
}

const useEventCraftPlan = (
  drops: Drops & { isLoading?: boolean },
  fullNeed: Record<string, number>,
  ingredients: IngredientCounts,
  isIngredientCommitPending: boolean,
) => {
  const questIds = useMemo(() => drops.quests.map((q) => q.id), [drops.quests])
  const isDataReady = !drops.isLoading && questIds.length > 0
  const canUseWorker = typeof Worker !== 'undefined'
  const workerRequest =
    useMemo((): EventCraftAllocationWorkerRequest | null => {
      if (!canUseWorker || !isDataReady) return null
      return {
        drops,
        fullNeed,
        ownedIngredients: ingredients,
        questIds,
        options: { recipes: EVENT_CRAFT_RECIPES_2026 },
      }
    }, [canUseWorker, isDataReady, drops, fullNeed, ingredients, questIds])
  const requestKey = `${questIds.join(',')}:${JSON.stringify(ingredients)}:${JSON.stringify(fullNeed)}`
  const worker = useEventCraftWorkerResult(
    canUseWorker && isDataReady,
    workerRequest,
    requestKey,
  )
  const syncPlan = useMemo(
    () =>
      canUseWorker || !isDataReady
        ? EMPTY_PLAN_RESULT
        : computeEventCraftPlan(drops, fullNeed, ingredients, questIds),
    [canUseWorker, isDataReady, drops, fullNeed, ingredients, questIds],
  )
  return {
    questIds,
    isDataReady,
    plan: canUseWorker ? worker.result : syncPlan,
    isPlanLoading: isIngredientCommitPending || worker.isPlanLoading,
    didPlanTimeout: worker.didPlanTimeout,
    isRemainingPending: !isIngredientCommitPending && worker.pending,
    timedOutPatternIds: worker.timedOutPatternIds,
  }
}

export const useEventCraftCalculation = (
  drops: Drops & { isLoading?: boolean },
  fullNeed: Record<string, number>,
  config: EventCraftAdvisorConfig,
  isIngredientCommitPending: boolean,
) => {
  const {
    questIds,
    isDataReady,
    plan,
    isPlanLoading,
    didPlanTimeout,
    isRemainingPending,
    timedOutPatternIds,
  } = useEventCraftPlan(
    drops,
    fullNeed,
    config.ingredients,
    isIngredientCommitPending,
  )
  const selectedPatternId = resolveVisiblePatternId(plan, config.planPattern)
  const selectedPattern = plan.patterns.find(
    (pattern) => pattern.id === selectedPatternId,
  )
  const { t } = useTranslation('material')
  const advice = useMemo(
    () =>
      resolveAdviceMessage({
        isDataLoading: !!drops.isLoading,
        isPlanLoading,
        didPlanTimeout,
        hasQuests: questIds.length > 0,
        selectedPattern,
        ingredients: config.ingredients,
        t: (key, fallback, options) => t(key, fallback, options),
      }),
    [
      config.ingredients,
      didPlanTimeout,
      drops.isLoading,
      isPlanLoading,
      questIds.length,
      selectedPattern,
      t,
    ],
  )
  return {
    plan,
    selectedPattern,
    selectedPatternId,
    advice,
    isDataReady,
    isPlanLoading,
    didPlanTimeout,
    isRemainingPending,
    timedOutPatternIds,
  }
}

export const useAdvisorState = () => {
  const [config, setConfig] = useLocalStorage<EventCraftAdvisorConfig>(
    STORAGE_KEYS.EVENT_CRAFT_ADVISOR,
    DEFAULT_EVENT_CRAFT_CONFIG,
    { onGet: migrateEventCraftConfig },
  )
  const [draftIngredients, setDraftIngredients] = useState(
    DEFAULT_EVENT_CRAFT_CONFIG.ingredients,
  )
  const [ingredientsDirty, setIngredientsDirty] = useState(false)
  const visibleIngredients = ingredientsDirty
    ? draftIngredients
    : config.ingredients
  const isIngredientCommitPending =
    ingredientsDirty &&
    !sameIngredientCounts(draftIngredients, config.ingredients)

  useEffect(() => {
    if (!isIngredientCommitPending) return
    const timer = window.setTimeout(() => {
      setConfig((previous) => ({
        ...previous,
        ingredients: draftIngredients,
      }))
    }, INGREDIENT_COMMIT_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [draftIngredients, isIngredientCommitPending, setConfig])

  const setIngredientCount = useCallback(
    (type: IngredientType, count: number) => {
      const next = clampIngredientCount(count)
      setDraftIngredients((previous) => {
        const base = ingredientsDirty ? previous : config.ingredients
        if (type === 'seafood') return { ...base, seafood: next }
        if (type === 'meat') return { ...base, meat: next }
        return { ...base, vegetable: next }
      })
      setIngredientsDirty(true)
    },
    [config.ingredients, ingredientsDirty],
  )

  const selectPattern = useCallback(
    (planPattern: EventCraftPatternId) =>
      setConfig((prev) => ({ ...prev, planPattern })),
    [setConfig],
  )

  const reset = useCallback(() => {
    setIngredientsDirty(false)
    setDraftIngredients(DEFAULT_EVENT_CRAFT_CONFIG.ingredients)
    setConfig(DEFAULT_EVENT_CRAFT_CONFIG)
  }, [setConfig])

  return {
    config,
    draftIngredients: visibleIngredients,
    isIngredientCommitPending,
    setConfig,
    setIngredientCount,
    selectPattern,
    reset,
  }
}
