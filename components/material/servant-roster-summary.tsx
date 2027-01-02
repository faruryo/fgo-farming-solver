'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import { WIDE_COLUMN_LAYOUTS } from '../../lib/servant-roster-import/constants'
import type { RosterImportResult } from '../../lib/servant-roster-import/types'

export type DoneResult = Extract<RosterImportResult, { kind: 'done' }>

/** 読み取らなかった画像の知らせ（読めなかった画像・6列と5列の表示の画像・「HP強化順」の画像） */
const UnreadImages: React.FC<{ result: DoneResult }> = ({ result }) => {
  const { t } = useTranslation('material')
  return (
    <>
      {result.unreadableImages.length > 0 && (
        <p style={{ color: 'var(--red)' }}>
          {t('roster-import-unreadable', '読めなかった画像: {{count}}枚（{{names}}）', {
            count: result.unreadableImages.length,
            names: result.unreadableImages.join(t('list-separator', '、')),
          })}
        </p>
      )}
      {WIDE_COLUMN_LAYOUTS.map(({ columns }) => {
        const names = result.wideColumnImages.filter((i) => i.columns === columns).map((i) => i.name)
        return (
          names.length > 0 && (
            <p key={columns} style={{ color: 'var(--red)' }}>
              {t('roster-import-wide-columns', '{{columns}}列の表示は読み取れません。7列の表示で撮ってください: {{names}}', {
                columns,
                names: names.join(t('list-separator', '、')),
              })}
            </p>
          )
        )
      })}
      {result.hpSortImages.length > 0 && (
        <p style={{ color: 'var(--red)' }}>
          {t('roster-import-hp-sort', '「HP強化順」の画像は読み取れません。フォウくんの攻撃力は「ATK強化順」で撮ってください: {{names}}', {
            names: result.hpSortImages.join(t('list-separator', '、')),
          })}
        </p>
      )}
    </>
  )
}

/** 読み取りのまとめ（読んだ枚数・当てた数・要確認の数・新しく所持になる数・読めなかった画像・6列と5列の表示の画像・撮り漏れ） */
export const RosterSummary: React.FC<{ result: DoneResult; matched: number; review: number; newlyOwned: number }> = ({
  result,
  matched,
  review,
  newlyOwned,
}) => {
  const { t } = useTranslation('material')
  return (
    <div className="flex flex-col gap-1 text-xs" style={{ color: 'var(--text2)' }} data-testid="roster-import-summary">
      <p className="flex flex-wrap gap-x-3 tabular-nums" style={{ color: 'var(--text)' }}>
        <span>{t('roster-import-summary-images', '{{count}}枚を読みました', { count: result.imageCount })}</span>
        <span>{t('roster-import-summary-rows', '読み取れた {{matched}} 騎 / 要確認 {{review}} 件', { matched, review })}</span>
        <span>{t('roster-import-summary-newly-owned', '新しく所持になる {{count}} 騎', { count: newlyOwned })}</span>
      </p>
      {newlyOwned > 0 && (
        <p>
          {t('roster-import-newly-owned-note', '（確定すると、育成計算機で {{count}} 騎が所持になり、必要な素材の合計に入る）', {
            count: newlyOwned,
          })}
        </p>
      )}
      <UnreadImages result={result} />
      {result.unsortedImageCount > 0 && (
        <p>
          {t('roster-import-unsorted', '並びを読めなかった画像: {{count}}枚（この画像は並び順の検査をしていません）', {
            count: result.unsortedImageCount,
          })}
        </p>
      )}
      {result.shortfall && (
        <p style={{ color: 'var(--red)' }}>
          {t('roster-import-shortfall', '所持サーヴァント {{owned}} のうち {{read}} 枚を読みました。撮り漏れがないか確かめてください', {
            owned: result.shortfall.owned,
            read: result.shortfall.read,
          })}
        </p>
      )}
    </div>
  )
}
