'use client'

import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { FarmingPurposeSelector } from '../../common/FarmingPurposeSelector'
import type { DenominatorMode } from '../../../lib/material-selection-advisor'

export const AdvisorToolbar = ({
  mode,
  purpose,
  onModeChange,
  children,
}: {
  mode: DenominatorMode
  purpose: string
  onModeChange: (mode: DenominatorMode) => void
  children?: ReactNode
}) => {
  const { t } = useTranslation('material')
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <FarmingPurposeSelector compact />
      <div className="flex items-center gap-2 text-sm">
        <span style={{ color: mode === 'ap' ? 'var(--gold)' : 'var(--text3)', fontWeight: 600 }}>
          {t('event-craft-ap-mode', 'AP節約優先')}
        </span>
        <Switch
          checked={mode === 'turn'}
          onCheckedChange={(c) => onModeChange(c ? 'turn' : 'ap')}
          aria-label={t('mode-switch', '最適化モード切り替え')}
        />
        <span style={{ color: mode === 'turn' ? 'var(--gold)' : 'var(--text3)', fontWeight: 600 }}>
          {t('event-craft-turn-mode', '周回数節約優先')}
        </span>
        {purpose === 'reserve' && (
          <span style={{ color: 'var(--gold)', fontWeight: 600, fontSize: 11 }}>
            {t('event-craft-stock-eval', 'ストック込みで評価中')}
          </span>
        )}
        {purpose === 'all' && (
          <span style={{ color: 'var(--text3)', fontSize: 11 }}>
            {t('common:farming-purpose-advisor-fallback', '配布評価は今の育成を使用')}
          </span>
        )}
      </div>
      {children}
    </div>
  )
}

export const AdvisorTotalField = ({
  total,
  onTotalChange,
}: {
  total: number
  onTotalChange: (total: number) => void
}) => (
  <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--text2)' }}>
    獲得可能総数
    <Input
      type="number"
      min={0}
      inputMode="numeric"
      className="w-24"
      value={total === 0 ? '' : total}
      placeholder="0"
      onChange={(e) => onTotalChange(Number(e.target.value))}
    />
  </label>
)
