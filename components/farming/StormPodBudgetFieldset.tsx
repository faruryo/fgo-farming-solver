'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import {
  StormPodBudgetControl,
  type StormPodBudgetControlProps,
} from '../common/StormPodBudgetControl'

export type StormPodBudgetFieldsetProps = Pick<
  StormPodBudgetControlProps,
  'maxPods' | 'onChange'
>

export const StormPodBudgetFieldset: React.FC<StormPodBudgetFieldsetProps> = ({
  maxPods,
  onChange,
}) => {
  const { t } = useTranslation('farming')

  return (
    <fieldset style={{ width: '100%' }}>
      <legend className="c-settings-section-label mb-4 flex">
        {t('storm-pod-budget-section', 'ストーム・ポッドの上限')}
      </legend>
      <div className="c-card w-full p-5">
        <StormPodBudgetControl maxPods={maxPods} onChange={onChange} className="gap-4" />
      </div>
    </fieldset>
  )
}
