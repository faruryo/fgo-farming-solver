'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { STORM_POD_STOCK_CAP } from '../../lib/farming/storm-pod'

export type StormPodBudgetControlProps = {
  maxPods: number | null
  onChange: (next: number | null) => void
  className?: string
}

type PresetValue = 'unlimited' | 'none' | 'stock' | 'custom'

const toPresetValue = (maxPods: number | null): PresetValue => {
  if (maxPods === null) return 'unlimited'
  if (maxPods === 0) return 'none'
  if (maxPods === STORM_POD_STOCK_CAP) return 'stock'
  return 'custom'
}

const presetItemClass =
  'h-8 px-3 text-xs font-medium data-[pressed]:bg-[color:var(--gold)] data-[pressed]:text-white aria-pressed:bg-[color:var(--gold)] aria-pressed:text-white'

const parseInputMaxPods = (raw: string): number | null | undefined => {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const parsed = Number.parseInt(trimmed, 10)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined
}

const resolvePresetNext = (
  selected: PresetValue | undefined,
  current: number | null,
): number | null | undefined => {
  if (!selected) return undefined
  if (selected === 'unlimited') return null
  if (selected === 'none') return 0
  if (selected === 'stock') return STORM_POD_STOCK_CAP
  return current === null || current === 0 ? STORM_POD_STOCK_CAP : current
}

const StormPodPresetToggle: React.FC<{
  preset: PresetValue
  onChange: (values: string[]) => void
}> = ({ preset, onChange }) => {
  const { t } = useTranslation('farming')
  return (
    <ToggleGroup
      value={[preset === 'custom' ? '' : preset]}
      onValueChange={onChange}
      size="sm"
      variant="outline"
      className="flex-wrap"
      aria-label={t('storm-pod-budget-preset-label', 'ストーム・ポッド上限プリセット')}
    >
      <ToggleGroupItem value="unlimited" className={presetItemClass}>
        {t('storm-pod-budget-unlimited', '制限なし')}
      </ToggleGroupItem>
      <ToggleGroupItem value="none" className={presetItemClass}>
        {t('storm-pod-budget-none', '使わない (0)')}
      </ToggleGroupItem>
      <ToggleGroupItem value="stock" className={presetItemClass}>
        {t('storm-pod-budget-preset-9', '手持ち上限 (9)')}
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

export const StormPodBudgetStatusBadge: React.FC<{ maxPods: number | null }> = ({
  maxPods,
}) => {
  const { t } = useTranslation('farming')
  if (maxPods === null) {
    return (
      <span className="shrink-0 text-xs text-muted-foreground">
        {t('storm-pod-budget-unlimited', '制限なし')}
      </span>
    )
  }
  const label =
    maxPods === 0
      ? t('storm-pod-badge-none', 'ポッドなし')
      : t('storm-pod-badge-cap', 'ポッド上限 {{count}}個', { count: maxPods })
  return (
    <span className="shrink-0 rounded-full border border-[color:var(--gold)]/40 bg-[color:var(--gold)]/10 px-2 py-0.5 text-xs font-medium text-[color:var(--gold)] tabular-nums">
      {label}
    </span>
  )
}

export const StormPodBudgetControl: React.FC<StormPodBudgetControlProps> = ({
  maxPods,
  onChange,
  className,
}) => {
  const { t } = useTranslation('farming')
  const preset = toPresetValue(maxPods)

  const handlePresetChange = (values: string[]) => {
    const next = resolvePresetNext(values[0] as PresetValue | undefined, maxPods)
    if (next !== undefined) onChange(next)
  }

  const handleNumberChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = parseInputMaxPods(event.currentTarget.value)
    if (next !== undefined) onChange(next)
  }

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <p className="text-xs text-muted-foreground leading-relaxed">
        {t(
          'storm-pod-budget-description',
          'ストーム・ポッドを消費するクエストの合計周回上限を設定します（毎日3個配布・所持上限9個）。',
        )}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <StormPodPresetToggle preset={preset} onChange={handlePresetChange} />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{t('storm-pod-budget-input-label', '上限数')}</span>
          <Input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={maxPods === null ? '' : String(maxPods)}
            onChange={handleNumberChange}
            placeholder={t('storm-pod-budget-input-placeholder', '無制限')}
            aria-label={t('storm-pod-budget-input-aria', 'ストーム・ポッドの上限回数')}
            className="w-24 h-8 text-right tabular-nums"
          />
        </label>
      </div>
    </div>
  )
}
