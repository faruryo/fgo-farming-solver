'use client'

import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import {
  EVENT_INGREDIENTS,
  IngredientCounts,
  IngredientType,
} from '../../../data/event-craft-recipes'
import { Input } from '@/components/ui/input'
import { ingredientCount } from './types'

type IngredientInputItemProps = {
  ing: (typeof EVENT_INGREDIENTS)[number]
  count: number
  onChange: (type: IngredientType, count: number) => void
}

const IngredientInputItem = ({
  ing,
  count,
  onChange,
}: IngredientInputItemProps) => {
  const { t } = useTranslation('material')
  return (
    <label
      className="flex items-center justify-between gap-2 rounded px-2 py-1.5 cursor-pointer"
      style={{
        background: 'var(--bg)',
        border: '1px solid var(--border)',
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Image
          src={ing.iconUrl}
          alt=""
          width={32}
          height={32}
          className="h-8 w-8 flex-shrink-0 object-contain rounded"
        />
        <span
          className="truncate text-xs font-medium"
          style={{ color: 'var(--text)' }}
        >
          {t(`ingredient-${ing.id}`, ing.name)}
        </span>
      </div>
      <Input
        type="number"
        min={0}
        inputMode="numeric"
        className="h-8 w-20 text-right"
        value={count === 0 ? '' : count}
        placeholder="0"
        onChange={(e) => onChange(ing.id, Number(e.target.value))}
      />
    </label>
  )
}

export const IngredientInputs = ({
  ingredients,
  onChange,
}: {
  ingredients: IngredientCounts
  onChange: (type: IngredientType, count: number) => void
}) => {
  const { t } = useTranslation('material')
  return (
    <div
      className="rounded-lg p-3"
      style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
    >
      <div
        className="mb-2 text-xs font-semibold"
        style={{ color: 'var(--text2)' }}
      >
        {t('event-craft-ingredients-heading', 'イベント食材所持数')}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {EVENT_INGREDIENTS.map((ing) => (
          <IngredientInputItem
            key={ing.id}
            ing={ing}
            count={ingredientCount(ingredients, ing.id)}
            onChange={onChange}
          />
        ))}
      </div>
    </div>
  )
}
