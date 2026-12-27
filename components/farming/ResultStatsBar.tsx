'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export type ResultStatsBarProps = {
  totalLap: number
  totalAp: number
  yen: number
  totalPods?: number
  estimatedDays?: number
  tooltips?: {
    lap: string
    ap: string
    cost: string
    pods?: string
    days?: string
  }
}

// 結果ページのモード別スタッツ(周回数 / 消費AP / 費用 / ストーム・ポッド消費 / 目安日数)。
// 旧 ProgressReportPanel の stats ブロックを切り出したもの。
export const ResultStatsBar: React.FC<ResultStatsBarProps> = ({
  totalLap,
  totalAp,
  yen,
  totalPods,
  estimatedDays,
  tooltips,
}) => {
  const { t } = useTranslation('farming')
  const showPods = typeof totalPods === 'number' && totalPods > 0
  const showDays = showPods && typeof estimatedDays === 'number' && estimatedDays > 0

  return (
    <div className="c-card p-3 text-sm">
      <div className="c-stats flex-wrap" style={{ justifyContent: 'flex-start', gap: 20 }}>
        <Tooltip>
          <TooltipTrigger render={<div className="c-stat" style={{ cursor: 'help' }} />}>
            <div className="c-stat-num">{totalLap}</div>
            <div className="c-stat-label">{t('result-stats-total-lap', '周回数')}</div>
          </TooltipTrigger>
          {tooltips && <TooltipContent>{tooltips.lap}</TooltipContent>}
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<div className="c-stat" style={{ cursor: 'help' }} />}>
            <div className="c-stat-num">{totalAp}</div>
            <div className="c-stat-label">{t('result-stats-total-ap', '消費AP')}</div>
          </TooltipTrigger>
          {tooltips && <TooltipContent>{tooltips.ap}</TooltipContent>}
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<div className="c-stat" style={{ cursor: 'help' }} />}>
            <div className="c-stat-num">¥{yen.toLocaleString()}</div>
            <div className="c-stat-label">{t('result-stats-cost', '費用')}</div>
          </TooltipTrigger>
          {tooltips && <TooltipContent>{tooltips.cost}</TooltipContent>}
        </Tooltip>
        {showPods && (
          <Tooltip>
            <TooltipTrigger render={<div className="c-stat" style={{ cursor: 'help' }} />}>
              <div className="c-stat-num">{totalPods}</div>
              <div className="c-stat-label">{t('result-stats-storm-pods', 'ポッド消費')}</div>
            </TooltipTrigger>
            {tooltips?.pods && <TooltipContent>{tooltips.pods}</TooltipContent>}
          </Tooltip>
        )}
        {showDays && (
          <Tooltip>
            <TooltipTrigger render={<div className="c-stat" style={{ cursor: 'help' }} />}>
              <div className="c-stat-num">
                {t('result-stats-estimated-days-value', '約{{days}}日', { days: estimatedDays })}
              </div>
              <div className="c-stat-label">{t('result-stats-estimated-days', '目安日数')}</div>
            </TooltipTrigger>
            {tooltips?.days && <TooltipContent>{tooltips.days}</TooltipContent>}
          </Tooltip>
        )}
      </div>
    </div>
  )
}
