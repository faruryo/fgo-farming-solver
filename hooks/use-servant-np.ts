'use client'

import { useEffect, useState } from 'react'
import type { ServantNpData } from '../lib/servant-np/types'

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

export type ServantNpStatus = 'idle' | 'loading' | 'ready' | 'error'

/** 宝具のデータ。`enabled` になるまで取りに行かず、読めた後は取り直さない */
export const useServantNp = (enabled: boolean): { data: ServantNpData | null; status: ServantNpStatus } => {
  const [data, setData] = useState<ServantNpData | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled || data) return
    let cancelled = false
    fetchServantNp()
      .then(value => {
        if (!cancelled) setData(value)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      // 次に取りに行くときは、失敗の表示から始めない
      setFailed(false)
    }
  }, [enabled, data])

  if (data) return { data, status: 'ready' }
  if (!enabled) return { data, status: 'idle' }
  return { data, status: failed ? 'error' : 'loading' }
}
