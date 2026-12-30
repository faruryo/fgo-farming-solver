'use client'

import Image from 'next/image'
import { KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Item } from '../../../interfaces/atlas-academy'
import { Drops } from '../../../lib/get-drops'
import { getItemIconUrl } from '../../../lib/get-item-icon-url'
import type {
  CraftAllocationItem,
  EventCraftPatternId,
  EventCraftPlanPattern,
  EventCraftPlanResult,
} from '../../../lib/event-craft-advisor'
import {
  ExpectedCraftYieldEntry,
  IngredientCounts,
  RecipeMaterialRarity,
  sumExpectedCraftYields,
} from '../../../data/event-craft-recipes'
import { CraftCardList, LeftoverFooter, LeftoverList } from './craft-card'
import {
  fmt,
  patternNameArgs,
  RARITY_ORDER,
  rarityFallbackLabel,
} from './types'
import { sortAllocations } from './use-event-craft-advisor'

const MaterialYieldIcon = ({
  iconUrl,
  alt,
}: {
  iconUrl: string
  alt: string
}) =>
  iconUrl ? (
    <Image
      src={iconUrl}
      alt={alt}
      width={28}
      height={28}
      className="h-7 w-7 flex-shrink-0 object-contain rounded"
    />
  ) : (
    <div
      className="h-7 w-7 flex-shrink-0 rounded"
      style={{ background: 'var(--border)' }}
    />
  )

const MaterialYieldTile = ({
  entry,
  deficitNeed,
}: {
  entry: ExpectedCraftYieldEntry
  deficitNeed: number
}) => {
  const { t } = useTranslation('material')
  const ratio =
    deficitNeed > 0
      ? Math.min(1, entry.amount / (entry.amount + deficitNeed))
      : 1
  const iconUrl = entry.atlasId ? getItemIconUrl(String(entry.atlasId)) : ''
  const materialName = t(`material-${entry.shortId}`, entry.name)

  return (
    <div
      className="flex items-center gap-2.5 rounded px-2.5 py-1.5"
      style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}
    >
      <MaterialYieldIcon iconUrl={iconUrl} alt={materialName} />
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span
            className="truncate font-medium"
            style={{ color: 'var(--text)' }}
          >
            {t('event-craft-expected-yield-amount', '{{name}} {{amount}}', {
              name: materialName,
              amount: fmt(entry.amount),
            })}
          </span>
          {deficitNeed > 0 && (
            <span className="flex-shrink-0" style={{ color: 'var(--text3)' }}>
              {t('event-craft-material-need-remaining', 'あと{{amount}}個', {
                amount: deficitNeed,
              })}
            </span>
          )}
        </div>
        <div
          className="h-1.5 w-full overflow-hidden rounded-full"
          style={{ background: 'var(--border)' }}
        >
          <div
            className="h-full rounded-full"
            style={{ width: `${ratio * 100}%`, background: 'var(--green)' }}
          />
        </div>
      </div>
    </div>
  )
}

const RarityZoneHeading = ({
  heading,
  subtotal,
  unitLabel,
}: {
  heading: string
  subtotal: number
  unitLabel: string
}) => {
  const { t } = useTranslation('material')
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-semibold" style={{ color: 'var(--text2)' }}>
        {heading}
      </span>
      {subtotal > 0 && (
        <span className="text-xs font-medium" style={{ color: 'var(--green)' }}>
          {t('event-craft-saved-equiv', '−{{amount}} {{unit}}', {
            amount: fmt(subtotal),
            unit: unitLabel,
          })}
        </span>
      )}
    </div>
  )
}

const RarityZoneEmptyNote = ({
  heading,
  rarityLabel,
}: {
  heading: string
  rarityLabel: string
}) => {
  const { t } = useTranslation('material')
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold" style={{ color: 'var(--text2)' }}>
        {heading}
      </span>
      <p className="text-xs" style={{ color: 'var(--text3)' }}>
        {t(
          'event-craft-rarity-zone-empty',
          '{{rarity}}レア素材は、今回の配分では対象の料理を作らないため期待獲得はありません',
          { rarity: rarityLabel },
        )}
      </p>
    </div>
  )
}

const RarityZone = ({
  rarity,
  allocations,
  items,
  dropItems,
  unitLabel,
}: {
  rarity: RecipeMaterialRarity
  allocations: CraftAllocationItem[]
  items: Item[]
  dropItems: Drops['items']
  unitLabel: string
}) => {
  const { t } = useTranslation('material')
  const rarityLabel = t(
    `event-craft-rarity-${rarity}`,
    rarityFallbackLabel(rarity),
  )
  const heading = t('event-craft-rarity-zone-heading', '{{rarity}}レア素材', {
    rarity: rarityLabel,
  })
  const zoneAllocations = sortAllocations(
    allocations.filter(
      (a) => a.recipe.targetItem.rarity === rarity && a.totalCount > 0,
    ),
  )
  if (zoneAllocations.length === 0) {
    return <RarityZoneEmptyNote heading={heading} rarityLabel={rarityLabel} />
  }
  const subtotal = zoneAllocations.reduce((sum, a) => sum + a.deficitSaved, 0)
  const deficitByShortId = new Map(
    allocations.map((a) => [a.recipe.targetItem.shortId, a.deficitNeed]),
  )
  const yieldEntries = sumExpectedCraftYields(zoneAllocations)
  return (
    <div className="flex flex-col gap-2">
      <RarityZoneHeading
        heading={heading}
        subtotal={subtotal}
        unitLabel={unitLabel}
      />
      <CraftCardList
        allocations={zoneAllocations}
        items={items}
        dropItems={dropItems}
        unitLabel={unitLabel}
      />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {yieldEntries.map((entry) => (
          <MaterialYieldTile
            key={entry.shortId}
            entry={entry}
            deficitNeed={deficitByShortId.get(entry.shortId) ?? 0}
          />
        ))}
      </div>
    </div>
  )
}

const PatternEvaluation = ({ pattern }: { pattern: EventCraftPlanPattern }) => {
  const { t } = useTranslation('material')
  const unit =
    pattern.metric === 'ap' ? t('unit-ap', 'AP') : t('unit-runs-full', '周回')
  const amount =
    pattern.metric === 'ap' ? pattern.residualApCost : pattern.residualTurnCost
  return (
    <span className="text-xs" style={{ color: 'var(--text2)' }}>
      {t('event-craft-residual-single', 'フリクエで あと{{amount}} {{unit}}', {
        amount: fmt(amount),
        unit,
      })}
    </span>
  )
}

const PatternAliasLine = ({
  aliases,
}: {
  aliases: readonly EventCraftPatternId[]
}) => {
  const { t } = useTranslation('material')
  if (aliases.length === 0) return null
  return (
    <span className="text-xs" style={{ color: 'var(--text3)' }}>
      {t('event-craft-alias-label', '同じ: {{names}}', {
        names: aliases
          .map((id) => {
            const args = patternNameArgs(id)
            return t(args[0], args[1])
          })
          .join('・'),
      })}
    </span>
  )
}

type PatternCardProps = {
  pattern: EventCraftPlanPattern
  selected: boolean
  onSelect: () => void
  items: Item[]
  dropItems: Drops['items']
}

const PatternCardContent = ({
  pattern,
  name,
  selected,
  items,
  dropItems,
  unit,
}: {
  pattern: EventCraftPlanPattern
  name: string
  selected: boolean
  items: Item[]
  dropItems: Drops['items']
  unit: string
}) => (
  <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span
        className="text-sm font-bold"
        style={{ color: selected ? 'var(--gold)' : 'var(--text)' }}
      >
        {name}
      </span>
      <PatternEvaluation pattern={pattern} />
    </div>
    <PatternAliasLine aliases={pattern.aliasOf} />
    {RARITY_ORDER.map((rarity) => (
      <RarityZone
        key={rarity}
        rarity={rarity}
        allocations={pattern.allocations}
        items={items}
        dropItems={dropItems}
        unitLabel={unit}
      />
    ))}
    <LeftoverList leftover={pattern.leftoverIngredients} />
  </>
)

const PatternCard = ({
  pattern,
  selected,
  onSelect,
  items,
  dropItems,
}: PatternCardProps) => {
  const { t } = useTranslation('material')
  const nameArgs = patternNameArgs(pattern.id)
  const name = t(nameArgs[0], nameArgs[1])
  const unit =
    pattern.metric === 'ap' ? t('unit-ap', 'AP') : t('unit-runs', '周')
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onSelect()
  }
  return (
    <div
      role="radio"
      aria-checked={selected}
      aria-label={name}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      className="flex cursor-pointer flex-col gap-2 rounded-lg p-3"
      style={{
        background: selected ? 'var(--panel2)' : 'var(--panel)',
        border: selected ? '1px solid var(--gold)' : '1px solid var(--border)',
      }}
    >
      <PatternCardContent
        pattern={pattern}
        name={name}
        selected={selected}
        items={items}
        dropItems={dropItems}
        unit={unit}
      />
    </div>
  )
}

type EventCraftPlanSectionProps = {
  plan: EventCraftPlanResult
  selectedPattern?: EventCraftPlanPattern
  selectedPatternId: EventCraftPatternId
  items: Item[]
  dropItems: Drops['items']
  unitLabel: string
  leftover: IngredientCounts
  hasInputs: boolean
  isRemainingPending: boolean
  timedOutPatternIds: EventCraftPatternId[]
  onSelectPattern: (id: EventCraftPatternId) => void
  onReset: () => void
}

const PatternProgressNotes = ({
  isRemainingPending,
  timedOutPatternIds,
}: {
  isRemainingPending: boolean
  timedOutPatternIds: EventCraftPatternId[]
}) => {
  const { t } = useTranslation('material')
  const timedOutNames = timedOutPatternIds
    .map((id) => t(...patternNameArgs(id)))
    .join(t('list-separator', '、'))
  return (
    <>
      {isRemainingPending && (
        <p className="text-sm text-muted-foreground">
          {t(
            'event-craft-pattern-pending',
            '残りのパターンを計算しています、先輩...',
          )}
        </p>
      )}
      {timedOutPatternIds.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t(
            'event-craft-pattern-timeout',
            '{{patterns}} の計算が時間内に終わりませんでした、先輩。',
            { patterns: timedOutNames },
          )}
        </p>
      )}
    </>
  )
}

export const EventCraftPlanSection = ({
  plan,
  selectedPattern,
  selectedPatternId,
  items,
  dropItems,
  unitLabel,
  leftover,
  hasInputs,
  isRemainingPending,
  timedOutPatternIds,
  onSelectPattern,
  onReset,
}: EventCraftPlanSectionProps) => {
  const { t } = useTranslation('material')
  return (
    <>
      <div
        role="radiogroup"
        aria-label={t('event-craft-pattern-group-label', '最適化パターン')}
        className="flex flex-col gap-2"
      >
        {plan.patterns.map((pattern) => (
          <PatternCard
            key={pattern.id}
            pattern={pattern}
            selected={pattern.id === selectedPatternId}
            onSelect={() => onSelectPattern(pattern.id)}
            items={items}
            dropItems={dropItems}
          />
        ))}
      </div>
      <PatternProgressNotes
        isRemainingPending={isRemainingPending}
        timedOutPatternIds={timedOutPatternIds}
      />
      {selectedPattern && (
        <LeftoverFooter
          leftover={leftover}
          hasInputs={hasInputs}
          totalSaved={selectedPattern.totalSaved}
          totalSurplusValue={selectedPattern.totalSurplusValue}
          unitLabel={unitLabel}
          onReset={onReset}
        />
      )}
    </>
  )
}
