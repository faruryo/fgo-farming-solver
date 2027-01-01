'use client'

import React from 'react'
import type { DashboardGacha } from '../../lib/master-data/types'
import { GachaLoading } from '../gacha/gacha-loading'
import { LuckyBagBoard } from './board'
import { useLuckyBagStore } from './use-lucky-bag-store'
import { useNpBoard } from './use-np'

/** bags は開催中の福袋（1種以上）。終了した召喚を外すのはページ側 */
export const LuckyBagPicker = ({ bags }: { bags: DashboardGacha[] }) => {
  const { loaded, levels, npView, setNpView, skipped, toggleSkip, ...store } = useLuckyBagStore()
  const np = useNpBoard(loaded && store.sortMode === 'np', {
    holdings: store.holdings,
    levels,
    view: npView,
    setView: setNpView,
    skipped,
    toggleSkip,
  })
  if (!loaded) return <GachaLoading />
  return <LuckyBagBoard bags={bags} {...store} np={np} />
}
