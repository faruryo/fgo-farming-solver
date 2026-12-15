import type { BothResult, Result } from '../interfaces/api'
import type { HistoryItem } from '../components/farming/FarmingHistoryChart'
import type { DashboardMeta } from './master-data/types'
import { STORAGE_KEYS } from './constants/storage-keys'

export type DashboardMetaResponse = DashboardMeta & { availableLotteryEventIds?: number[] }

/** この端末に記録された直近の結果 URL から結果 ID を取り出す。無ければ空文字。 */
export const readStoredResultId = (): string => {
  try {
    const url = localStorage.getItem(STORAGE_KEYS.FARMING_RESULTS)
    if (url && url.startsWith('/farming/results/')) {
      return url.split('/farming/results/')[1]
    }
  } catch {
    return ''
  }
  return ''
}

export const fetchDashboardMeta = async (): Promise<DashboardMetaResponse> => {
  const response = await fetch('/api/dashboard-meta')
  if (!response.ok) {
    throw new Error('Failed to fetch dashboard meta')
  }
  return (await response.json()) as DashboardMetaResponse
}

/** 計算履歴を取得する。失敗時は null。 */
export const fetchHistory = async (): Promise<HistoryItem[] | null> => {
  const res = await fetch('/api/farming/history')
  if (!res.ok) return null
  const json: unknown = await res.json()
  return Array.isArray(json) ? (json as HistoryItem[]) : null
}

export const fetchResult = async (id: string): Promise<Result | BothResult | null> => {
  const res = await fetch(`/api/farming/results/${id}`)
  if (!res.ok) return null
  const json: unknown = await res.json()
  return json as Result | BothResult
}
