import { useState, useEffect } from 'react'
import { DashboardMeta } from '../lib/master-data/types'
import { isCacheFresh } from '../lib/cache-ttl'

export type DashboardMetaResponse = DashboardMeta & { availableLotteryEventIds?: number[] }

export const DASHBOARD_META_TTL_MS = 5 * 60 * 1000

let inFlightPromise: Promise<DashboardMetaResponse> | null = null
let cachedData: DashboardMetaResponse | null = null
let cachedAt: number | null = null

export const fetchDashboardMeta = (now: number = Date.now()): Promise<DashboardMetaResponse> => {
  if (cachedData !== null && isCacheFresh(cachedAt, DASHBOARD_META_TTL_MS, now)) {
    return Promise.resolve(cachedData)
  }
  if (inFlightPromise) return inFlightPromise

  inFlightPromise = fetch('/api/dashboard-meta')
    .then(async (response) => {
      if (!response.ok) {
        throw new Error('Failed to fetch dashboard meta')
      }
      const json: DashboardMetaResponse = await response.json()
      cachedData = json
      cachedAt = Date.now()
      return json
    })
    .finally(() => {
      inFlightPromise = null
    })

  return inFlightPromise
}

export const __resetDashboardMetaCacheForTest = () => {
  inFlightPromise = null
  cachedData = null
  cachedAt = null
}

export const useDashboardMeta = () => {
  const [data, setData] = useState<DashboardMetaResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    let cancelled = false

    fetchDashboardMeta()
      .then((json) => {
        if (!cancelled) {
          setData(json)
          setError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e : new Error('Unknown error'))
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  return { data, isLoading, error }
}
