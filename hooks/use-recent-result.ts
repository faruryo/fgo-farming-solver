import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { Result, BothResult } from '../interfaces/api'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'
import { isCacheFresh } from '../lib/cache-ttl'
import {
  fetchFarmingHistory,
  invalidateFarmingHistoryCache,
} from './use-farming-history'

export type RecentResultData = Result | BothResult

export const RECENT_RESULT_TTL_MS = 30 * 1000

const inFlightResults = new Map<string, Promise<RecentResultData | null>>()
const cachedResults = new Map<string, { data: RecentResultData; cachedAt: number }>()
let resultCacheVersion = 0
let seenAuthenticated = false

export const invalidateRecentResultCache = () => {
  resultCacheVersion += 1
  inFlightResults.clear()
  cachedResults.clear()
}

export const __resetRecentResultCacheForTest = () => {
  invalidateRecentResultCache()
  seenAuthenticated = false
}

/** この端末に記録された直近の結果 URL から結果 ID を取り出す。無ければ空文字。 */
const readStoredResultId = (): string => {
  const url = localStorage.getItem(STORAGE_KEYS.FARMING_RESULTS)
  if (url && url.startsWith('/farming/results/')) {
    return url.split('/farming/results/')[1]
  }
  return ''
}

export const fetchResult = (
  id: string,
  now: number = Date.now(),
): Promise<RecentResultData | null> => {
  const cached = cachedResults.get(id)
  if (cached && isCacheFresh(cached.cachedAt, RECENT_RESULT_TTL_MS, now)) {
    return Promise.resolve(cached.data)
  }
  const existing = inFlightResults.get(id)
  if (existing) return existing

  const version = resultCacheVersion
  const promise = fetch(`/api/farming/results/${id}`)
    .then(async (res) => {
      if (!res.ok) {
        cachedResults.delete(id)
        return null
      }
      const json: unknown = await res.json()
      const data = json as RecentResultData
      if (version === resultCacheVersion) {
        cachedResults.set(id, { data, cachedAt: Date.now() })
      }
      return data
    })
    .catch((err) => {
      cachedResults.delete(id)
      throw err
    })
    .finally(() => {
      if (inFlightResults.get(id) === promise) {
        inFlightResults.delete(id)
      }
    })

  inFlightResults.set(id, promise)
  return promise
}

const loadAuthenticatedRecent = async (
  storedId: string,
  includeResult: boolean,
): Promise<{ historyCount: number; result: RecentResultData | null }> => {
  if (!includeResult) {
    const history = await fetchFarmingHistory()
    return { historyCount: history?.length ?? 0, result: null }
  }

  if (storedId) {
    const [history, data] = await Promise.all([
      fetchFarmingHistory(),
      fetchResult(storedId),
    ])
    return { historyCount: history?.length ?? 0, result: data }
  }

  const history = await fetchFarmingHistory()
  const historyCount = history?.length ?? 0
  if (!history || history.length === 0) {
    return { historyCount, result: null }
  }
  const data = await fetchResult(history[0].id)
  return { historyCount, result: data }
}

const syncAuthCacheState = (isAuthenticated: boolean) => {
  if (isAuthenticated) {
    seenAuthenticated = true
    return
  }
  if (seenAuthenticated) {
    // サインアウト時は履歴・結果キャッシュを破棄して再読込させる。
    invalidateFarmingHistoryCache()
    invalidateRecentResultCache()
    seenAuthenticated = false
  }
}

export interface UseRecentResultOptions {
  includeResult?: boolean
}

export function useRecentResult(options?: UseRecentResultOptions) {
  const includeResult = options?.includeResult ?? true
  const { status } = useSession()
  const [result, setResult] = useState<RecentResultData | null>(null)
  const [historyCount, setHistoryCount] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // ログイン状態の確認中は何も読まない。確認中に読み終えると、件数 0 を前提にした
    // 表示（FarmingWizard など）がログインユーザーにも一瞬出て消えるため。
    if (status === 'loading') return
    // 計算履歴はログインユーザーだけのもの。未ログインでは取得せず、
    // この端末に記録された結果の URL からだけ読む。
    const isAuthenticated = status === 'authenticated'
    syncAuthCacheState(isAuthenticated)

    let cancelled = false

    async function fetchRecent() {
      // ログインから未ログインに変わったときに履歴由来の結果と件数を残さないよう、毎回捨ててから読み直す。
      setResult(null)
      setHistoryCount(0)
      setLoading(true)
      try {
        const storedId = readStoredResultId()
        const loaded = isAuthenticated
          ? await loadAuthenticatedRecent(storedId, includeResult)
          : {
              historyCount: 0,
              result: includeResult && storedId ? await fetchResult(storedId) : null,
            }
        if (cancelled) return
        setHistoryCount(loaded.historyCount)
        if (loaded.result) setResult(loaded.result)
      } catch (e) {
        console.error('Failed to fetch recent result', e)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void fetchRecent()
    return () => {
      cancelled = true
    }
  }, [status, includeResult])

  return { result, historyCount, loading: loading || status === 'loading' }
}
