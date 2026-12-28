'use client'

import React from 'react'
import { Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { PeriodSummary, ProgressTier } from '../../lib/progress/types'
import { staticOrigin, region } from '../../constants/atlasacademy'

// サーヴァントの顔アイコンURL。Atlas の Faces 命名規則は f_<servantId * 10>.png。
const servantFaceUrl = (servantId: string): string =>
  `${staticOrigin}/${region}/Faces/f_${Number(servantId) * 10}.png`

const TIER_STYLES: Record<
  ProgressTier,
  { bg: string; border: string; labelKey: string; boxShadow?: string; labelClassName?: string }
> = {
  // large よりさらに強い特別な配色・装飾(design.md D2/spec: 達成感の視覚的演出)。
  legendary: {
    bg: 'linear-gradient(135deg, rgba(255,140,60,0.38), rgba(217,176,68,0.16))',
    border: '#ff8c3c',
    boxShadow: '0 0 0 1px rgba(255,140,60,0.25), 0 4px 16px rgba(255,140,60,0.25)',
    labelKey: 'progress-tier-legendary',
    labelClassName: 'text-base font-bold',
  },
  large: {
    bg: 'linear-gradient(135deg, rgba(217,176,68,0.25), rgba(217,176,68,0.06))',
    border: '#d9b044',
    labelKey: 'progress-tier-large',
  },
  medium: {
    bg: 'rgba(96,200,144,0.12)',
    border: '#60c890',
    labelKey: 'progress-tier-medium',
  },
  small: {
    bg: 'rgba(120,150,200,0.10)',
    border: '#7896c8',
    labelKey: 'progress-tier-small',
  },
  none: {
    bg: 'rgba(180,180,180,0.08)',
    border: '#888',
    labelKey: 'progress-tier-none',
  },
}

type RowProps = {
  label: string
  value: React.ReactNode
  highlight?: boolean
}
const Row: React.FC<RowProps> = ({ label, value, highlight }) => (
  <div className="flex items-baseline justify-between gap-3 py-1">
    <span className="text-xs text-muted-foreground">{label}</span>
    <span
      className={highlight ? 'font-semibold tabular-nums' : 'tabular-nums'}
      style={highlight ? { color: 'var(--gold)' } : undefined}
    >
      {value}
    </span>
  </div>
)

export type ProgressReportContentProps = {
  summary: PeriodSummary
}

const formatCompareLabel = (
  elapsedMinutes: number,
  t: ReturnType<typeof useTranslation<'farming'>>['t'],
): string => {
  const days = Math.round(elapsedMinutes / 1440)
  if (days <= 0) return t('progress-compare-today')
  if (days === 1) return t('progress-compare-yesterday')
  return t('progress-compare-days-ago', { count: days })
}

const ForwardLapsSection: React.FC<{ summary: PeriodSummary; borderColor: string }> = ({
  summary,
  borderColor,
}) => {
  const { t } = useTranslation('farming')
  if (typeof summary.forwardLaps !== 'number' || summary.forwardLaps <= 0) return null
  const parts = [
    typeof summary.forwardApEquivalent === 'number'
      ? t('progress-forward-ap-equivalent', {
          count: Math.round(summary.forwardApEquivalent).toLocaleString(),
        })
      : null,
    typeof summary.forwardYen === 'number'
      ? t('progress-forward-cost', {
          count: Math.round(summary.forwardYen).toLocaleString(),
        })
      : null,
  ].filter(Boolean)

  return (
    <div>
      <div className="text-xs font-semibold flex items-center gap-1 text-muted-foreground">
        {t('progress-forward-heading')}
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label="計算について"
                className="inline-flex items-center cursor-help"
              />
            }
          >
            <Info className="w-3.5 h-3.5" />
          </TooltipTrigger>
          <TooltipContent className="max-w-[240px] text-left leading-relaxed">
            {t('progress-forward-tooltip')}
          </TooltipContent>
        </Tooltip>
      </div>
      <div className="text-2xl font-bold tabular-nums leading-tight" style={{ color: borderColor }}>
        {t('progress-forward-value', {
          count: Math.round(summary.forwardLaps).toLocaleString(),
        })}
      </div>
      {parts.length > 0 && (
        <div className="text-[11px] text-muted-foreground tabular-nums">
          {parts.join(' ・ ')}
        </div>
      )}
    </div>
  )
}

const ActivityBreakdownSection: React.FC<{ summary: PeriodSummary }> = ({ summary }) => {
  const { t } = useTranslation('farming')
  const itemsFarmed = summary.itemsFarmed ?? 0
  const effortLaps = summary.effortLaps ?? 0
  const skillDelta = summary.skillDelta ?? 0
  if (itemsFarmed <= 0 && effortLaps <= 0 && skillDelta <= 0 && summary.growthTotal <= 0) {
    return null
  }
  return (
    <div className="flex flex-col">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
        {t('progress-activity-heading')}
      </div>
      {effortLaps > 0 && (
        <div className="text-xs text-muted-foreground py-1">
          {t('progress-effort-laps', { count: Math.round(effortLaps).toLocaleString() })}
        </div>
      )}
      {itemsFarmed > 0 && (
        <Row label={t('progress-items-farmed')} value={`+${itemsFarmed.toLocaleString()}`} highlight />
      )}
      {skillDelta > 0 && (
        <Row label={t('progress-skill-delta')} value={`+${skillDelta.toLocaleString()}`} highlight />
      )}
      {summary.growthTotal > 0 && (
        <Row label={t('progress-growth-total')} value={`+${summary.growthTotal.toLocaleString()}`} highlight />
      )}
    </div>
  )
}

const NewServantsSection: React.FC<{ newServants: PeriodSummary['newServants'] }> = ({
  newServants,
}) => {
  const { t } = useTranslation('farming')
  if (!newServants?.length) return null
  return (
    <div className="mt-2">
      <div className="text-xs text-muted-foreground mb-1">
        {t('progress-new-servants', { count: newServants.length })}
      </div>
      <ul className="text-sm flex flex-col gap-1">
        {newServants.slice(0, 5).map((s) => (
          <li key={s.servantId} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 min-w-0">
              <span className="u-face-frame shrink-0" style={{ width: 28, height: 28 }}>
                <img src={servantFaceUrl(s.servantId)} alt={s.servantName ?? s.servantId} loading="lazy" />
              </span>
              <span className="truncate">{s.servantName ?? `#${s.servantId}`}</span>
            </span>
            <span className="tabular-nums text-[11px] font-semibold shrink-0" style={{ color: 'var(--gold)' }}>
              NEW
            </span>
          </li>
        ))}
        {newServants.length > 5 && (
          <li className="text-[11px] text-muted-foreground">
            {t('progress-new-servants-more', { count: newServants.length - 5 })}
          </li>
        )}
      </ul>
    </div>
  )
}

const ServantGrowthSection: React.FC<{ servantGrowth: PeriodSummary['servantGrowth'] }> = ({
  servantGrowth,
}) => {
  const { t } = useTranslation('farming')
  if (servantGrowth.length === 0) return null
  return (
    <div className="mt-2">
      <div className="text-xs text-muted-foreground mb-1">
        {t('progress-servant-growth', { count: servantGrowth.length })}
      </div>
      <ul className="text-sm flex flex-col gap-0.5">
        {servantGrowth.slice(0, 5).map((g) => (
          <li key={g.servantId} className="flex justify-between gap-3">
            <span className="truncate">{g.servantName ?? `#${g.servantId}`}</span>
            <span className="tabular-nums text-muted-foreground">
              {t('progress-servant-growth-delta', { count: g.delta })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const FALLBACK_KEYS: Record<NonNullable<PeriodSummary['fallback']>, string> = {
  first_time: 'progress-first-time',
  no_snapshot_for_period: 'progress-no-snapshot',
  zero_progress: 'progress-zero',
}

export const ProgressReportContent: React.FC<ProgressReportContentProps> = ({
  summary,
}) => {
  const { t } = useTranslation('farming')
  const style = TIER_STYLES[summary.tier]

  return (
    <div
      className="rounded-lg p-4 flex flex-col gap-3"
      style={{
        background: style.bg,
        borderLeft: `3px solid ${style.border}`,
        boxShadow: style.boxShadow,
      }}
    >
      <div className="flex items-center justify-between">
        <span className={style.labelClassName ?? 'text-sm font-semibold'}>
          {t(style.labelKey)}
        </span>
      </div>

      {summary.fallback ? (
        <p className="text-sm">{t(FALLBACK_KEYS[summary.fallback])}</p>
      ) : (
        <>
          <div className="text-xs text-muted-foreground">
            {t('progress-compare-caption', { label: formatCompareLabel(summary.elapsedMinutes, t) })}
          </div>
          <ForwardLapsSection summary={summary} borderColor={style.border} />
          <ActivityBreakdownSection summary={summary} />
          <NewServantsSection newServants={summary.newServants} />
          <ServantGrowthSection servantGrowth={summary.servantGrowth} />
          <div className="text-[10px] text-muted-foreground mt-2">
            {t('progress-elapsed-minutes', { count: summary.elapsedMinutes })}
          </div>
        </>
      )}
    </div>
  )
}
