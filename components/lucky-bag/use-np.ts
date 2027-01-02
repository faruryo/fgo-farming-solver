'use client'

import { useMemo } from 'react'
import { useServantNp } from '../../hooks/use-servant-np'
import type { Holdings } from '../../lib/lucky-bag'
import { createNpRanking, hasUnenteredLowRarity, type NpJudgement, type NpRanking, type NpView } from '../../lib/np-top3'
import type { ServantLevels } from '../../lib/servant-levels'

type NpInput = {
  holdings: Holdings
  levels: ServantLevels
  view: NpView
  setView: (view: NpView) => void
  skipped: ReadonlySet<number>
  toggleSkip: (id: number) => void
}

export type NpReady = NpInput & {
  status: 'ready'
  ranking: NpRanking
  judge: (id: number) => NpJudgement
  /** 手持ちに、宝具Lv が未入力の★4以下がいる */
  hasUnentered: boolean
}

/** 宝具を重ねたい順のときの状態。読み込み中と、データを読めないときは判定を持たない */
export type NpBoard = NpReady | (NpInput & { status: 'loading' | 'failed' })

export const useNpBoard = (enabled: boolean, input: NpInput): NpBoard | null => {
  const { data, quests, status } = useServantNp(enabled)
  const { holdings, levels, view } = input
  const computed = useMemo(() => {
    if (!enabled || !data) return null
    const ranking = createNpRanking(data, holdings, levels, view, quests)
    return { ranking, judge: ranking.judge, hasUnentered: hasUnenteredLowRarity(data, holdings) }
  }, [enabled, data, quests, holdings, levels, view])
  if (!enabled) return null
  if (computed) return { ...input, ...computed, status: 'ready' }
  return { ...input, status: status === 'error' ? 'failed' : 'loading' }
}
