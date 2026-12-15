'use client'

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import type { BothResult, Result } from '../../interfaces/api'
import type { HistoryItem } from '../farming/FarmingHistoryChart'
import {
  type DashboardMetaResponse,
  fetchDashboardMeta,
  fetchHistory,
  fetchResult,
  readStoredResultId,
} from '../../lib/dashboard-data'

type FarmingResult = Result | BothResult | null

export interface DashboardMetaContextValue {
  readonly data: DashboardMetaResponse | null
  readonly isLoading: boolean
  readonly error: Error | null
}

export interface DashboardFarmingContextValue {
  readonly result: FarmingResult
  readonly history: HistoryItem[]
  readonly historyCount: number
  readonly loading: boolean
}

const DashboardMetaContext = createContext<DashboardMetaContextValue | null>(null)
const DashboardFarmingContext = createContext<DashboardFarmingContextValue | null>(null)

export const useDashboardMetaContext = (): DashboardMetaContextValue | null =>
  useContext(DashboardMetaContext)

export const useDashboardFarmingContext = (): DashboardFarmingContextValue | null =>
  useContext(DashboardFarmingContext)

interface ProviderProps {
  readonly children: React.ReactNode
}

const loadAuthenticatedFarmingData = async (
  storedId: string,
): Promise<{ history: HistoryItem[]; result: FarmingResult }> => {
  if (storedId) {
    const [fetchedHistory, fetchedResult] = await Promise.all([
      fetchHistory(),
      fetchResult(storedId),
    ])
    return { history: fetchedHistory ?? [], result: fetchedResult }
  }

  const fetchedHistory = await fetchHistory()
  const history = fetchedHistory ?? []
  if (history.length === 0) {
    return { history, result: null }
  }
  const fetchedResult = await fetchResult(history[0].id)
  return { history, result: fetchedResult }
}

const DashboardMetaProvider: React.FC<ProviderProps> = ({ children }) => {
  const [data, setData] = useState<DashboardMetaResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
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

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const value = useMemo<DashboardMetaContextValue>(
    () => ({ data, isLoading, error }),
    [data, isLoading, error],
  )

  return <DashboardMetaContext.Provider value={value}>{children}</DashboardMetaContext.Provider>
}

const DashboardFarmingProvider: React.FC<ProviderProps> = ({ children }) => {
  const { status } = useSession()
  const [result, setResult] = useState<FarmingResult>(null)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (status === 'loading') return
    const isAuthenticated = status === 'authenticated'
    let cancelled = false

    const load = async () => {
      setResult(null)
      setHistory([])
      setLoading(true)
      try {
        const storedId = readStoredResultId()
        if (isAuthenticated) {
          const loaded = await loadAuthenticatedFarmingData(storedId)
          if (cancelled) return
          setHistory(loaded.history)
          if (loaded.result) setResult(loaded.result)
          return
        }

        if (!storedId) return
        const fetchedResult = await fetchResult(storedId)
        if (!cancelled && fetchedResult) setResult(fetchedResult)
      } catch (e) {
        console.error('Failed to fetch recent result', e)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [status])

  const value = useMemo<DashboardFarmingContextValue>(
    () => ({
      result,
      history,
      historyCount: history.length,
      loading: loading || status === 'loading',
    }),
    [result, history, loading, status],
  )

  return (
    <DashboardFarmingContext.Provider value={value}>{children}</DashboardFarmingContext.Provider>
  )
}

export const DashboardDataProvider: React.FC<ProviderProps> = ({ children }) => (
  <DashboardMetaProvider>
    <DashboardFarmingProvider>{children}</DashboardFarmingProvider>
  </DashboardMetaProvider>
)
