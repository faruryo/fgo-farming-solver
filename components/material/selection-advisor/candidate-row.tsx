'use client'

import Image from 'next/image'
import { Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { getItemIconUrl } from '../../../lib/get-item-icon-url'
import type { DenominatorMode } from '../../../lib/material-selection-advisor'
import { advisorUnit, formatAdvisorNumber, type AdvisorRow } from './advice'

const ProgressBar = ({ row }: { row: AdvisorRow }) => {
  const denom = Math.max(row.required, row.owned + row.allocated, 1)
  const ownedPct = (Math.min(row.owned, denom) / denom) * 100
  const allocPct =
    (Math.min(row.allocated, Math.max(0, denom - row.owned)) / denom) * 100
  const shortPct = Math.max(0, 100 - ownedPct - allocPct)
  return (
    <div
      className="flex h-2 w-full overflow-hidden rounded-full"
      style={{ background: 'var(--border)' }}
      role="img"
      aria-label={`所持 ${row.owned}・推奨獲得 ${row.allocated}・不足 ${row.stillShort}`}
    >
      <div style={{ width: `${ownedPct}%`, background: 'var(--ok)' }} />
      <div
        style={{
          width: `${allocPct}%`,
          background: 'linear-gradient(90deg, var(--gold2), var(--gold))',
        }}
      />
      <div style={{ width: `${shortPct}%`, background: 'rgba(176,48,48,0.35)' }} />
    </div>
  )
}

const CandidateBadge = ({ row }: { row: AdvisorRow }) => {
  if (row.allocated > 0) {
    return (
      <span
        className="flex-shrink-0 rounded px-2 py-0.5 text-xs font-bold"
        style={{ background: 'var(--accent)', color: 'var(--gold)' }}
      >
        推奨 +{row.allocated}
      </span>
    )
  }
  if (row.noDropData) {
    return (
      <span className="flex-shrink-0 text-xs" style={{ color: 'var(--text3)' }}>
        対象外
      </span>
    )
  }
  if (row.byproduct) {
    return (
      <span className="flex flex-shrink-0 items-center gap-1 text-xs" style={{ color: 'var(--steel)' }}>
        交換の効果なし
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label="詳しい説明"
                className="inline-flex items-center justify-center rounded-full outline-none"
                style={{ color: 'var(--steel)' }}
              />
            }
          >
            <Info className="h-3.5 w-3.5" />
          </TooltipTrigger>
          <TooltipContent className="max-w-[15rem] text-left">
            他の不足素材を集める周回で自然にドロップするため、交換でもらっても総周回数は変わりません。交換枠は他の素材に回すのがおすすめです。
          </TooltipContent>
        </Tooltip>
      </span>
    )
  }
  return (
    <span className="flex-shrink-0 text-xs" style={{ color: 'var(--text3)' }}>
      {row.deficiency === 0 ? '不足なし' : '推奨 0'}
    </span>
  )
}

const CandidateValueNote = ({ row, mode }: { row: AdvisorRow; mode: DenominatorMode }) => {
  if (row.noDropData) {
    return <span style={{ color: 'var(--text3)' }}>フリクエ恒常ドロップ無し</span>
  }
  if (row.byproduct) {
    return <span style={{ color: 'var(--steel)' }}>他素材の周回で自然に揃う(削減 0)</span>
  }
  if (row.deficiency > 0) {
    return (
      <span>
        約 {formatAdvisorNumber(row.valuePerCopy)} {advisorUnit(mode)}/個 削減
      </span>
    )
  }
  return null
}

const CandidateRowMeta = ({ row, mode }: { row: AdvisorRow; mode: DenominatorMode }) => {
  const { t } = useTranslation('material')
  return (
    <div className="mt-1 flex flex-wrap gap-x-3 text-xs" style={{ color: 'var(--text2)' }}>
      <span>{t('advisor-owned', '所持 {{n}}', { n: row.owned })}</span>
      <span>{t('advisor-required', '必要 {{n}}', { n: row.required })}</span>
      {row.stockBuffer > 0 && (
        <span style={{ color: 'var(--text3)' }}>
          {t(
            'advisor-required-buffer-note-purpose',
            '(育成 {{training}} / 在庫基準 {{buffer}} の大きい方)',
            { training: row.trainingRequired, buffer: row.stockBuffer },
          )}
        </span>
      )}
      {row.stillShort > 0 && (
        <span style={{ color: 'var(--red)' }}>
          {t('advisor-shortage', '不足 {{n}}', { n: row.stillShort })}
        </span>
      )}
      <CandidateValueNote row={row} mode={mode} />
      {row.saved > 0 && (
        <span style={{ color: 'var(--green)' }}>
          −{formatAdvisorNumber(row.saved)} {advisorUnit(mode)}
        </span>
      )}
    </div>
  )
}

export const CandidateRowCard = ({
  row,
  mode,
  onRemove,
}: {
  row: AdvisorRow
  mode: DenominatorMode
  onRemove: (id: string) => void
}) => (
  <div
    className="flex items-center gap-3 rounded-lg px-3 py-2"
    style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
  >
    {row.item.icon ? (
      <Image
        src={getItemIconUrl(row.item.icon)}
        alt={row.item.name}
        width={36}
        height={36}
        className="flex-shrink-0 rounded"
      />
    ) : (
      <div className="h-9 w-9 flex-shrink-0 rounded" style={{ background: 'var(--border)' }} />
    )}
    <div className="min-w-0 flex-1">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold" style={{ color: 'var(--text)' }}>
          {row.item.name}
        </span>
        <CandidateBadge row={row} />
      </div>
      <div className="mt-1">
        <ProgressBar row={row} />
      </div>
      <CandidateRowMeta row={row} mode={mode} />
    </div>
    <button
      type="button"
      aria-label={`${row.item.name} を削除`}
      onClick={() => onRemove(row.id)}
      className="flex-shrink-0 rounded p-1 text-lg leading-none transition-colors hover:bg-[var(--accent)]"
      style={{ color: 'var(--text3)' }}
    >
      ×
    </button>
  </div>
)
