import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { Result, BothResult } from '../interfaces/api'
import { useDashboardFarmingContext } from '../components/dashboard/DashboardDataProvider'
import { fetchHistory, fetchResult, readStoredResultId } from '../lib/dashboard-data'

export function useRecentResult() {
  const ctx = useDashboardFarmingContext()
  const hasProvider = ctx !== null
  const { status } = useSession()
  const [result, setResult] = useState<Result | BothResult | null>(null)
  const [historyCount, setHistoryCount] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (hasProvider) return
    // ログイン状態の確認中は何も読まない。確認中に読み終えると、件数 0 を前提にした
    // 表示（FarmingWizard など）がログインユーザーにも一瞬出て消えるため。
    if (status === 'loading') return
    // 計算履歴はログインユーザーだけのもの。未ログインでは取得せず、
    // この端末に記録された結果の URL からだけ読む。
    const isAuthenticated = status === 'authenticated'
    let cancelled = false

    async function fetchRecent() {
      // ログインから未ログインに変わったときに履歴由来の結果と件数を残さないよう、毎回捨ててから読み直す。
      setResult(null)
      setHistoryCount(0)
      setLoading(true)
      try {
        let id = readStoredResultId()

        if (isAuthenticated) {
          const history = await fetchHistory()
          if (cancelled) return
          if (history) {
            setHistoryCount(history.length)
            if (!id && history.length > 0) id = history[0].id
          }
        }

        if (!id) return

        const data = await fetchResult(id)
        if (!cancelled && data) setResult(data)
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
  }, [hasProvider, status])

  if (ctx !== null) {
    return { result: ctx.result, historyCount: ctx.historyCount, loading: ctx.loading }
  }

  return { result, historyCount, loading: loading || status === 'loading' }
}
