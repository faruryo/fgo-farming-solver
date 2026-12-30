'use client'

import Image from 'next/image'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Item } from '../../../interfaces/atlas-academy'
import { Drops } from '../../../lib/get-drops'
import type { CraftAllocationItem } from '../../../lib/event-craft-advisor'
import {
  EVENT_INGREDIENTS,
  IngredientCounts,
} from '../../../data/event-craft-recipes'
import { Button } from '@/components/ui/button'
import { fmt, getItemIcon } from './types'

const CraftCardBadges = ({ item }: { item: CraftAllocationItem }) => {
  const { t } = useTranslation('material')
  return (
    <div className="flex flex-shrink-0 items-center gap-1.5">
      {item.deficitCount > 0 && (
        <span
          className="rounded px-2 py-0.5 text-xs font-bold"
          style={{ background: 'var(--accent)', color: 'var(--gold)' }}
        >
          {t('event-craft-rec-badge', '{{count}}個', {
            count: item.deficitCount,
          })}
        </span>
      )}
      {item.surplusCount > 0 && (
        <span
          className="rounded px-2 py-0.5 text-xs font-bold"
          style={{
            background: 'rgba(59, 130, 246, 0.15)',
            color: 'var(--blue, #3b82f6)',
            border: '1px solid rgba(59, 130, 246, 0.3)',
          }}
        >
          {t('event-craft-surplus-badge', '余剰 +{{count}}', {
            count: item.surplusCount,
          })}
        </span>
      )}
      {item.totalCount === 0 && (
        <span className="text-xs" style={{ color: 'var(--text3)' }}>
          {t('event-craft-rec-zero', '推奨 0')}
        </span>
      )}
    </div>
  )
}

const CraftCardCosts = ({ costs }: { costs: IngredientCounts }) => {
  const { t } = useTranslation('material')
  return (
    <div
      className="flex items-center gap-1.5 flex-wrap"
      aria-label={t(
        'event-craft-costs-format',
        '{{seafood}}海鮮 / {{meat}}お肉 / {{vegetable}}野菜',
        {
          seafood: costs.seafood,
          meat: costs.meat,
          vegetable: costs.vegetable,
        },
      )}
    >
      {EVENT_INGREDIENTS.map((ing) => {
        const amount = costs[ing.id]
        if (amount <= 0) return null
        return (
          <span
            key={ing.id}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs"
            style={{
              background: 'var(--bg)',
              border: '1px solid var(--border)',
            }}
          >
            <Image
              src={ing.iconUrl}
              alt={t(`ingredient-${ing.id}-short`, ing.shortName)}
              width={16}
              height={16}
              className="h-4 w-4 object-contain"
            />
            <span className="font-semibold" style={{ color: 'var(--text)' }}>
              {amount}
            </span>
          </span>
        )
      })}
    </div>
  )
}

const CraftCardMeta = ({
  costs,
  deficitSaved,
  surplusValue,
  unitLabel,
}: {
  costs: IngredientCounts
  deficitSaved: number
  surplusValue: number
  unitLabel: string
}) => {
  const { t } = useTranslation('material')
  return (
    <div
      className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs"
      style={{ color: 'var(--text2)' }}
    >
      <CraftCardCosts costs={costs} />
      <div className="flex items-center gap-2 font-medium ml-auto">
        {deficitSaved > 0 && (
          <span style={{ color: 'var(--green)' }}>
            {t('event-craft-saved-equiv', '−{{amount}} {{unit}}', {
              amount: fmt(deficitSaved),
              unit: unitLabel,
            })}
          </span>
        )}
        {surplusValue > 0 && (
          <span style={{ color: 'var(--blue, #3b82f6)' }}>
            {t('event-craft-surplus-equiv', '+{{amount}} {{unit}}相当', {
              amount: fmt(surplusValue),
              unit: unitLabel,
            })}
          </span>
        )}
      </div>
    </div>
  )
}

const CraftCardImage = ({
  dishIconUrl,
  materialIconUrl,
  materialName,
}: {
  dishIconUrl?: string
  materialIconUrl: string | null
  materialName: string
}) => {
  const mainIcon = dishIconUrl || materialIconUrl

  return (
    <div className="relative h-10 w-10 flex-shrink-0">
      {mainIcon ? (
        <Image
          src={mainIcon}
          alt=""
          width={40}
          height={40}
          className="h-10 w-10 object-contain rounded"
        />
      ) : (
        <div
          className="h-10 w-10 rounded"
          style={{ background: 'var(--border)' }}
        />
      )}
      {dishIconUrl && materialIconUrl && (
        <div
          className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full p-0.5 shadow"
          style={{
            background: 'var(--panel2)',
            border: '1px solid var(--border)',
          }}
        >
          <Image
            src={materialIconUrl}
            alt={materialName}
            width={18}
            height={18}
            className="h-4 w-4 object-contain rounded-full"
          />
        </div>
      )}
    </div>
  )
}

const PerDishYieldLine = ({
  deficitNeed,
  deficitCount,
}: {
  deficitNeed: number
  deficitCount: number
}) => {
  const { t } = useTranslation('material')
  if (deficitNeed <= 0 && deficitCount <= 0) return null
  return (
    <p className="mt-0.5 text-xs" style={{ color: 'var(--text3)' }}>
      {deficitNeed > 0
        ? t('event-craft-deficit-need', '不足 あと{{amount}}個', {
            amount: deficitNeed,
          })
        : t(
            'event-craft-deficit-need-byproduct',
            'この素材の不足はなし(同レア素材のついで獲得のため採用)',
          )}
    </p>
  )
}

const CraftCardHeader = ({
  dishName,
  materialName,
  item,
}: {
  dishName: string
  materialName: string
  item: CraftAllocationItem
}) => (
  <div className="flex items-center justify-between gap-2">
    <div className="flex min-w-0 items-center gap-2">
      <span
        className="truncate text-sm font-semibold"
        style={{ color: 'var(--text)' }}
      >
        {dishName}
      </span>
      <span className="truncate text-xs" style={{ color: 'var(--text3)' }}>
        ({materialName})
      </span>
    </div>
    <CraftCardBadges item={item} />
  </div>
)

const CraftCard = ({
  item,
  catItem,
  dropItem,
  unitLabel,
}: {
  item: CraftAllocationItem
  catItem?: Item
  dropItem?: Drops['items'][number]
  unitLabel: string
}) => {
  const { t } = useTranslation('material')
  const recipe = item.recipe
  const materialIconUrl = getItemIcon(
    catItem,
    dropItem,
    recipe.targetItem.atlasId,
  )
  const isSelected = item.totalCount > 0
  const dishName = t(`recipe-${recipe.id}`, recipe.name)
  const materialName = t(
    `material-${recipe.targetItem.shortId}`,
    catItem?.name ?? recipe.targetItem.name,
  )

  return (
    <div
      className="flex items-center gap-3 rounded-lg px-3 py-2"
      style={{
        background: isSelected ? 'var(--panel2)' : 'var(--panel)',
        border: isSelected
          ? '1px solid var(--border2)'
          : '1px solid var(--border)',
        opacity: isSelected ? 1 : 0.75,
      }}
    >
      <CraftCardImage
        dishIconUrl={recipe.iconUrl}
        materialIconUrl={materialIconUrl}
        materialName={materialName}
      />
      <div className="min-w-0 flex-1">
        <CraftCardHeader
          dishName={dishName}
          materialName={materialName}
          item={item}
        />
        <PerDishYieldLine
          deficitNeed={item.deficitNeed}
          deficitCount={item.deficitCount}
        />
        <CraftCardMeta
          costs={recipe.costs}
          deficitSaved={item.deficitSaved}
          surplusValue={item.surplusValue}
          unitLabel={unitLabel}
        />
      </div>
    </div>
  )
}

export const CraftCardList = ({
  allocations,
  items,
  dropItems,
  unitLabel,
}: {
  allocations: CraftAllocationItem[]
  items: Item[]
  dropItems: Drops['items']
  unitLabel: string
}) => {
  const itemsByAtlasId = useMemo(() => {
    const m = new Map<number, Item>()
    for (const it of items) m.set(it.id, it)
    return m
  }, [items])

  const dropItemByAtlasId = useMemo(() => {
    const m = new Map<number, Drops['items'][number]>()
    for (const it of dropItems) if (it.atlasId != null) m.set(it.atlasId, it)
    return m
  }, [dropItems])

  return (
    <div className="flex flex-col gap-2">
      {allocations.map((item) => (
        <CraftCard
          key={item.recipe.id}
          item={item}
          catItem={itemsByAtlasId.get(item.recipe.targetItem.atlasId)}
          dropItem={dropItemByAtlasId.get(item.recipe.targetItem.atlasId)}
          unitLabel={unitLabel}
        />
      ))}
    </div>
  )
}

export const LeftoverList = ({ leftover }: { leftover: IngredientCounts }) => {
  const { t } = useTranslation('material')
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="font-medium text-xs" style={{ color: 'var(--text2)' }}>
        {t('event-craft-leftover-title', '余った食材')}:
      </span>
      <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
        {EVENT_INGREDIENTS.map((ing) => (
          <div key={ing.id} className="flex items-center gap-1">
            <Image
              src={ing.iconUrl}
              alt=""
              width={18}
              height={18}
              className="h-4.5 w-4.5 object-contain"
            />
            <span style={{ color: 'var(--text)' }}>
              {t(`ingredient-${ing.id}-short`, ing.shortName)}{' '}
              {leftover[ing.id]}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export const LeftoverFooter = ({
  leftover,
  hasInputs,
  totalSaved,
  totalSurplusValue,
  unitLabel,
  onReset,
}: {
  leftover: IngredientCounts
  hasInputs: boolean
  totalSaved: number
  totalSurplusValue: number
  unitLabel: string
  onReset: () => void
}) => {
  const { t } = useTranslation('material')
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-sm"
      style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
    >
      <LeftoverList leftover={leftover} />
      <div className="flex items-center gap-3 ml-auto">
        {hasInputs && (
          <Button type="button" variant="ghost" size="sm" onClick={onReset}>
            {t('event-craft-clear-inputs', '食材数をリセット')}
          </Button>
        )}
        {totalSaved > 0 && (
          <span
            className="font-semibold text-sm"
            style={{ color: 'var(--green)' }}
          >
            {t('event-craft-total-saved', '合計 −{{amount}} {{unit}} 節約', {
              amount: fmt(totalSaved),
              unit: unitLabel,
            })}
          </span>
        )}
        {totalSurplusValue > 0 && (
          <span
            className="font-semibold text-sm"
            style={{ color: 'var(--blue, #3b82f6)' }}
          >
            {t(
              'event-craft-total-surplus',
              '余剰獲得 +{{amount}} {{unit}} 相当',
              {
                amount: fmt(totalSurplusValue),
                unit: unitLabel,
              },
            )}
          </span>
        )}
      </div>
    </div>
  )
}
