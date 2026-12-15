import { useState, useEffect } from 'react'
import { useDashboardMetaContext } from '../components/dashboard/DashboardDataProvider'
import { type DashboardMetaResponse, fetchDashboardMeta } from '../lib/dashboard-data'

export type { DashboardMetaResponse }

export const useDashboardMeta = () => {
  const ctx = useDashboardMetaContext()
  const hasProvider = ctx !== null
  const [data, setData] = useState<DashboardMetaResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    if (hasProvider) return
    let cancelled = false

    const fetchData = async () => {
      try {
        setIsLoading(true)
        const json = await fetchDashboardMeta()
        if (!cancelled) setData(json)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e : new Error('Unknown error'))
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void fetchData()
    return () => {
      cancelled = true
    }
  }, [hasProvider])

  if (ctx !== null) {
    return { data: ctx.data, isLoading: ctx.isLoading, error: ctx.error }
  }

  return { data, isLoading, error }
}
