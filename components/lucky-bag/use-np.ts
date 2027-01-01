'use client'

import { useMemo } from 'react'
import { useServantNp } from '../../hooks/use-servant-np'
import type { Holdings } from '../../lib/lucky-bag'
import { createNpRanking, type NpJudgement, type NpRanking, type NpView } from '../../lib/np-top3'
import type { ServantLevels } from '../../lib/servant-levels'
import type { ServantNpData } from '../../lib/servant-np/types'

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

/** 印を付けるたびに判定し直さないように、1騎ずつ覚えておく */
const cachedJudge = (ranking: NpRanking) => {
  const cache = new Map<number, NpJudgement>()
  return (id: number): NpJudgement => {
    const known = cache.get(id)
    if (known) return known
    const judgement = ranking.judge(id)
    cache.set(id, judgement)
    return judgement
  }
}

const hasUnenteredLowRarity = (data: ServantNpData, holdings: Holdings): boolean => {
  const rarities = new Map(Object.entries(data.servants).map(([id, s]) => [Number(id), s.rarity]))
  return [...holdings].some(([id, npLv]) => npLv === null && (rarities.get(id) ?? 5) < 5)
}

export const useNpBoard = (enabled: boolean, input: NpInput): NpBoard | null => {
  const { data, status } = useServantNp(enabled)
  const { holdings, levels, view } = input
  const computed = useMemo(() => {
    if (!enabled || !data) return null
    const ranking = createNpRanking(data, holdings, levels, view)
    return { ranking, judge: cachedJudge(ranking), hasUnentered: hasUnenteredLowRarity(data, holdings) }
  }, [enabled, data, holdings, levels, view])
  if (!enabled) return null
  if (computed) return { ...input, ...computed, status: 'ready' }
  return { ...input, status: status === 'error' ? 'failed' : 'loading' }
}
