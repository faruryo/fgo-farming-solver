'use client'

import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useGachaWanted, useNpSkip } from '../../hooks/use-gacha-wanted'
import { useHoldings } from '../../hooks/use-holdings'
import { useNpView } from '../../hooks/use-np-view'
import { useServantNp } from '../../hooks/use-servant-np'
import type { DashboardGacha } from '../../lib/master-data/types'
import { createNpRanking, hasUnenteredLowRarity } from '../../lib/np-top3'
import { isLeftOut, pickupTargets, type PickupMarks } from '../../lib/pickup-gacha'
import { Note } from '../lucky-bag/note'
import { GachaLoading } from './gacha-loading'
import { NpNote } from './np-note'
import { NpViewControls } from './np-view-controls'
import { PickupList } from './pickup-list'
import { Top3Panel } from './top3-panel'

const usePickupStore = () => {
  const { holdings, levels, loaded: holdingsLoaded } = useHoldings()
  const { wanted, setWanted, loaded: wantedLoaded } = useGachaWanted()
  const { skipped, setSkipped, loaded: skippedLoaded } = useNpSkip()
  const { view, setView, loaded: viewLoaded } = useNpView()
  const { data, quests, status } = useServantNp(true)
  const ranking = useMemo(
    () => (data ? createNpRanking(data, holdings, levels, view, quests) : null),
    [data, quests, holdings, levels, view],
  )
  // 手持ちと宝具のデータが揃ってから1回で並べる
  const loaded =
    holdingsLoaded && wantedLoaded && skippedLoaded && viewLoaded && (status === 'ready' || status === 'error')
  const marks: PickupMarks = { holdings, wanted, skipped }
  const toggleWanted = (id: number) => setWanted([id], !wanted.has(id))
  const toggleSkip = (id: number) => setSkipped([id], !skipped.has(id))
  return { loaded, levels, marks, toggleWanted, toggleSkip, view, setView, data, ranking }
}

export const PickupSection = ({ gachas }: { gachas: DashboardGacha[] }) => {
  const { t } = useTranslation(['gacha', 'luckyBag'])
  const { loaded, levels, marks, toggleWanted, toggleSkip, view, setView, data, ranking } = usePickupStore()
  if (!loaded) return <GachaLoading />
  const { holdings } = marks
  const candidateIds = [...new Set(gachas.flatMap(pickupTargets).map(s => s.id))].filter(id => !isLeftOut(id, marks))

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-[color:var(--text2)]">
        {t('pickup-lead', '開催中のピックアップ召喚 {{n}}種。引くと手持ちの top3 が上がるかを見比べます。', { n: gachas.length })}
      </p>
      {holdings.size === 0 && (
        <Note
          text={t('luckyBag:no-holdings', '所持サーヴァントを入れると、手持ちに合わせて並びます。')}
          linkLabel={t('luckyBag:no-holdings-link', '育成素材計算機で所持を入れる')}
        />
      )}
      {data && ranking ? (
        <>
          <NpViewControls view={view} onChange={setView} hasUnentered={hasUnenteredLowRarity(data, holdings)} />
          <Top3Panel ranking={ranking} view={view} candidateIds={candidateIds} drawn />
        </>
      ) : (
        <p className="text-[13px] text-[color:var(--text2)]">
          {t('pickup-no-np', '宝具のデータを読み込めないので、「ほしい」と未所持が多い順に並べています。')}
        </p>
      )}
      <PickupList
        gachas={gachas}
        orderKey={JSON.stringify(view)}
        marks={marks}
        levels={levels}
        judge={ranking?.judge ?? null}
        questTotal={ranking?.questTotal ?? 0}
        onToggleWanted={toggleWanted}
        onToggleSkip={toggleSkip}
      />
      {ranking && <NpNote quests={ranking.questTotal > 0} />}
    </div>
  )
}
