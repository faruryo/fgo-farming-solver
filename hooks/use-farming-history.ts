import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import type { HistoryItem } from '../components/farming/FarmingHistoryChart'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'
import { isCacheFresh } from '../lib/cache-ttl'

export const FARMING_HISTORY_TTL_MS = 30 * 1000

let inFlightPromise: Promise<HistoryItem[] | null> | null = null
let cachedHistory: HistoryItem[] | null = null
let cachedAt: number | null = null
let cacheVersion = 0

export const invalidateFarmingHistoryCache = () => {
  cacheVersion += 1
  inFlightPromise = null
  cachedHistory = null
  cachedAt = null
}

export const __resetFarmingHistoryCacheForTest = () => {
  invalidateFarmingHistoryCache()
}

if (typeof window !== 'undefined') {
  window.addEventListener('ls-sync', (event) => {
    const detail = (event as CustomEvent<{ key?: string }>).detail
    if (detail?.key === STORAGE_KEYS.FARMING_RESULTS) {
      invalidateFarmingHistoryCache()
    }
  })
}

/** 計算履歴を取得する（in-flight 重複排除 + 30秒 TTL キャッシュ）。失敗時は null。 */
export const fetchFarmingHistory = (now: number = Date.now()): Promise<HistoryItem[] | null> => {
  if (cachedHistory !== null && isCacheFresh(cachedAt, FARMING_HISTORY_TTL_MS, now)) {
    return Promise.resolve(cachedHistory)
  }
  if (inFlightPromise) return inFlightPromise

  const version = cacheVersion
  const promise = fetch('/api/farming/history')
    .then(async (res) => {
      if (!res.ok) return null
      const json: unknown = await res.json()
      if (!Array.isArray(json)) return null
      const items = json as HistoryItem[]
      if (version === cacheVersion) {
        cachedHistory = items
        cachedAt = Date.now()
      }
      return items
    })
    .finally(() => {
      if (inFlightPromise === promise) {
        inFlightPromise = null
      }
    })

  inFlightPromise = promise
  return promise
}

export function useFarmingHistory() {
  const { status } = useSession()
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (status === 'loading') return

    let cancelled = false

    async function loadHistory() {
      if (status !== 'authenticated') {
        invalidateFarmingHistoryCache()
        setHistory([])
        setLoading(false)
        return
      }

      setLoading(true)
      try {
        const data = await fetchFarmingHistory()
        if (!cancelled) {
          setHistory(data ?? [])
        }
      } catch (err) {
        console.error(err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadHistory()
    return () => {
      cancelled = true
    }
  }, [status])

  return {
    history,
    historyCount: history.length,
    loading: loading || status === 'loading',
  }
}
