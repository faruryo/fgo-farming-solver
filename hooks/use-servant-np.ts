'use client'

import { useEffect, useState } from 'react'
import { QUEST_WAVES_VERSION, type WaveQuest } from '../lib/quest-waves/types'
import { SERVANT_NP_OLDEST_VERSION, type ServantNpData } from '../lib/servant-np/types'

/** 件数は無くても並べられるので、敵のデータはこの時間までしか待たない */
const QUEST_TIMEOUT_MS = 8000

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object'

const isServantNpData = (value: unknown): value is ServantNpData =>
  isRecord(value) && isRecord(value.servants) && isRecord(value.affinity)

const fetchServantNp = async (): Promise<ServantNpData> => {
  const response = await fetch('/api/servant-np')
  if (!response.ok) throw new Error('servant-np request failed')
  const value: unknown = await response.json()
  if (!isServantNpData(value)) throw new Error('invalid servant-np data')
  return value
}

const fetchQuests = async (): Promise<WaveQuest[] | null> => {
  const response = await fetch('/api/quest-waves', { signal: AbortSignal.timeout(QUEST_TIMEOUT_MS) })
  if (!response.ok) return null
  const value: unknown = await response.json()
  // 古い版は数える対象が違い、種類ごとの名前と合わない
  if (!isRecord(value) || value.version !== QUEST_WAVES_VERSION) return null
  return Array.isArray(value.quests) && value.quests.length > 0 ? (value.quests as WaveQuest[]) : null
}

type NpSource = {
  data: ServantNpData
  /** 周回クエストの敵。読めないときと古い版のときは null で、件数だけを出さない */
  quests: WaveQuest[] | null
}

/** 後から件数が足されて並びが変わらないように、両方が揃ってから渡す */
const fetchSource = async (withQuests: boolean): Promise<NpSource> => {
  const [data, quests] = await Promise.all([fetchServantNp(), withQuests ? fetchQuests().catch(() => null) : null])
  // 古い版の宝具のデータには、敵の特性と照らす値が無い
  return { data, quests: (data.version ?? 0) >= SERVANT_NP_OLDEST_VERSION ? quests : null }
}

export type ServantNpStatus = 'idle' | 'loading' | 'ready' | 'error'

/**
 * 宝具のデータと、周回クエストの敵。`enabled` になるまで取りに行かず、読めた後は取り直さない。
 * 件数を出さない画面は `withQuests` を false にして、敵のデータを取らず、待たない
 */
export const useServantNp = (
  enabled: boolean,
  withQuests = true,
): { data: ServantNpData | null; quests: WaveQuest[] | null; status: ServantNpStatus } => {
  const [source, setSource] = useState<NpSource | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled || source) return
    let cancelled = false
    fetchSource(withQuests)
      .then(value => {
        if (!cancelled) setSource(value)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      // 次に取りに行くときは、失敗の表示から始めない
      setFailed(false)
    }
  }, [enabled, source, withQuests])

  if (source) return { ...source, status: 'ready' }
  if (!enabled) return { data: null, quests: null, status: 'idle' }
  return { data: null, quests: null, status: failed ? 'error' : 'loading' }
}
