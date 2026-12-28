'use client'

import { useTranslation } from 'react-i18next'
import { useDrops } from '../../hooks/use-drops'
import type { IngredientCounts } from '../../data/event-craft-recipes'
import { ServantPraise } from '../farming/ServantPraise'
import { IngredientInputs } from './event-craft-advisor/ingredient-inputs'
import { EventCraftPlanSection } from './event-craft-advisor/plan-section'
import {
  EventCraftAdvisorConfig,
  EventCraftAdvisorProps,
  INGREDIENT_COMMIT_DELAY_MS,
  migrateEventCraftConfig,
} from './event-craft-advisor/types'
import {
  useAdvisorState,
  useEventCraftCalculation,
} from './event-craft-advisor/use-event-craft-advisor'

export type { EventCraftAdvisorConfig, EventCraftAdvisorProps }
export { INGREDIENT_COMMIT_DELAY_MS, migrateEventCraftConfig }

const EMPTY_LEFTOVER: IngredientCounts = {
  seafood: 0,
  meat: 0,
  vegetable: 0,
}

const StockEvalBadge = () => {
  const { t } = useTranslation('material')
  return (
    <span
      className="self-start text-xs font-semibold"
      style={{ color: 'var(--gold)' }}
    >
      {t('event-craft-stock-eval', 'ストック込みで評価中')}
    </span>
  )
}

export const EventCraftAdvisor = ({
  items = [],
  fullNeed,
  stockEnabled = false,
}: EventCraftAdvisorProps) => {
  const drops = useDrops()
  const state = useAdvisorState()
  const calc = useEventCraftCalculation(
    drops,
    fullNeed,
    state.config,
    state.isIngredientCommitPending,
  )
  const { t } = useTranslation('material')
  const unitLabel =
    calc.selectedPattern?.metric === 'ap'
      ? t('unit-ap', 'AP')
      : t('unit-runs', '周')
  const showPlan =
    calc.isDataReady &&
    !calc.isPlanLoading &&
    !calc.didPlanTimeout &&
    calc.plan.patterns.length > 0
  return (
    <div className="flex flex-col gap-4">
      {stockEnabled && <StockEvalBadge />}
      <IngredientInputs
        ingredients={state.draftIngredients}
        onChange={state.setIngredientCount}
      />
      <ServantPraise message={calc.advice} size={44} />
      {showPlan && (
        <EventCraftPlanSection
          plan={calc.plan}
          selectedPattern={calc.selectedPattern}
          selectedPatternId={calc.selectedPatternId}
          items={items}
          dropItems={drops.items}
          unitLabel={unitLabel}
          leftover={calc.selectedPattern?.leftoverIngredients ?? EMPTY_LEFTOVER}
          hasInputs={Object.values(state.config.ingredients).some(
            (value) => value > 0,
          )}
          isRemainingPending={calc.isRemainingPending}
          timedOutPatternIds={calc.timedOutPatternIds}
          onSelectPattern={state.selectPattern}
          onReset={state.reset}
        />
      )}
    </div>
  )
}
