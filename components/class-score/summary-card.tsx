'use client'

import React from 'react'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Check, Sparkles, Target } from 'lucide-react'
import type { ItemIconUrlOf } from '../../lib/class-score/item-icons'
import { ItemTiles, QP_ID, SAND_ID, TORCH_IDS } from './item-amounts'

type SummaryMetricsProps = {
  totalMaterials: Record<string, number>
  iconUrlOf: ItemIconUrlOf
}

export type ClassScoreSummaryProps = SummaryMetricsProps & {
  targetCount: number
  completedCount: number
}

const SummaryResultLink: React.FC = () => {
  const { t } = useTranslation('classScore')
  return (
    <div className="bg-muted/40 p-3 rounded-lg flex flex-col justify-between">
      <div>
        <span className="text-muted-foreground block mb-0.5">
          {t('summary.actionDesc', '周回ソルバー反映')}
        </span>
        <span className="text-[11px] text-muted-foreground">
          {t('summary.syncNote', '計算時に素材目標へ自動合算されます')}
        </span>
      </div>
      <Link
        href="/material/result"
        className="text-xs text-primary hover:underline font-semibold inline-flex items-center gap-0.5 mt-1"
      >
        <span>{t('summary.goToResult', '必要数一覧を見る')}</span>
        <ArrowRight className="w-3 h-3" />
      </Link>
    </div>
  )
}

const SummaryMetrics: React.FC<SummaryMetricsProps> = ({ totalMaterials, iconUrlOf }) => (
  <div className="space-y-3 text-xs">
    <ItemTiles
      ids={[QP_ID, SAND_ID, ...TORCH_IDS]}
      materials={totalMaterials}
      iconUrlOf={iconUrlOf}
    />
    <SummaryResultLink />
  </div>
)

const SummaryHeader: React.FC<{
  targetCount: number
  completedCount: number
}> = ({ targetCount, completedCount }) => {
  const { t } = useTranslation('classScore')
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-primary" />
        <h2 className="font-bold text-sm">
          {t('summary.title', '目標集計サマリー')}
        </h2>
      </div>
      <div className="flex items-center gap-3 text-xs">
        <span className="text-muted-foreground inline-flex items-center gap-1">
          <Target className="w-3.5 h-3.5 text-primary" aria-hidden />
          {t('summary.targetCount', '目標')}:{' '}
          <strong className="text-primary font-bold text-sm">
            {targetCount}
          </strong>{' '}
          / 9
        </span>
        {completedCount > 0 && (
          <span className="text-muted-foreground inline-flex items-center gap-1">
            <Check className="w-3.5 h-3.5 text-sky-500" aria-hidden />
            {t('summary.completedCount', '解放済')}:{' '}
            <strong className="text-sky-600 dark:text-sky-400 font-bold text-sm">
              {completedCount}
            </strong>
          </span>
        )}
      </div>
    </div>
  )
}

export const ClassScoreSummary: React.FC<ClassScoreSummaryProps> = ({
  targetCount,
  completedCount,
  totalMaterials,
  iconUrlOf,
}) => {
  const { t } = useTranslation('classScore')

  return (
    <div className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-sm space-y-4">
      <SummaryHeader
        targetCount={targetCount}
        completedCount={completedCount}
      />

      {targetCount === 0 ? (
        <div className="text-center py-4 text-xs text-muted-foreground">
          {t(
            'summary.empty',
            '目標に設定されているクラススコアはありません。下のカードから目標にするクラスを選んでください。',
          )}
        </div>
      ) : (
        <SummaryMetrics totalMaterials={totalMaterials} iconUrlOf={iconUrlOf} />
      )}
    </div>
  )
}
