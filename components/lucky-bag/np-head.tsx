'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import type { NpView } from '../../lib/np-top3'
import { NpViewControls } from '../gacha/np-view-controls'
import { Top3Panel } from '../gacha/top3-panel'
import { Note } from './note'
import type { NpBoard } from './use-np'

const UnenteredNote = ({ unentered }: { unentered: NpView['unentered'] }) => {
  const { t } = useTranslation('luckyBag')
  return (
    <Note
      text={
        unentered === 5
          ? t('np-unentered-max', '宝具Lv が未入力の★5は宝具1、★4以下は宝具5とみなしています。')
          : t('np-unentered', '宝具Lv が未入力の所持サーヴァントは、宝具1とみなしています。')
      }
      linkLabel={t('np-unentered-link', '育成素材計算機で宝具Lv を入れる')}
    />
  )
}

type NpHeadProps = {
  np: NpBoard
  /** 福袋の対象の★5（重ねなくていい騎も含む） */
  targetIds: readonly number[]
}

/** 宝具を重ねたい順のときだけ出す、一覧の上の部分 */
export const NpHead = ({ np, targetIds }: NpHeadProps) => {
  const { t } = useTranslation('luckyBag')
  const ready = np.status === 'ready' ? np : null
  const lowUnentered = ready?.hasUnentered ?? false
  // 順位を比べるときは、福袋の対象でない手持ちの宝具Lv も結果に効く
  const countedIds = ready ? [...np.holdings.keys()] : targetIds
  const unentered = countedIds.some((id) => np.holdings.get(id) === null)
  return (
    <>
      {np.status === 'failed' && (
        <p className="text-[13px]">{t('np-failed', '宝具のデータを読み込めないので、重ねられる騎の数で並べています。')}</p>
      )}
      {ready && <NpViewControls view={ready.view} onChange={ready.setView} hasUnentered={ready.hasUnentered} />}
      {unentered && <UnenteredNote unentered={lowUnentered ? np.view.unentered : 1} />}
      {ready && (
        <Top3Panel
          ranking={ready.ranking}
          view={ready.view}
          candidateIds={targetIds.filter((id) => !ready.skipped.has(id))}
        />
      )}
    </>
  )
}
