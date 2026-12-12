// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'

const mockSession = vi.fn().mockReturnValue({ data: null, status: 'unauthenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

import {
  FARMING_HISTORY_TTL_MS,
  __resetFarmingHistoryCacheForTest,
  fetchFarmingHistory,
  invalidateFarmingHistoryCache,
  useFarmingHistory,
} from './use-farming-history'

const sampleHistory = [
  { id: 'h1', objective: 'ap', total_ap: 100, total_lap: 3, created_at: '2026-01-01 00:00:00' },
  { id: 'h2', objective: 'ap', total_ap: 200, total_lap: 6, created_at: '2026-01-02 00:00:00' },
]

beforeEach(() => {
  __resetFarmingHistoryCacheForTest()
  mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useFarmingHistory module cache', () => {
  it('concurrent callers share a single /api/farming/history request', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(sampleHistory),
    })
    vi.stubGlobal('fetch', fetchMock)

    const [a, b] = await Promise.all([fetchFarmingHistory(), fetchFarmingHistory()])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(a).toEqual(sampleHistory)
    expect(b).toEqual(sampleHistory)
  })

  it('reuses cached history within 30s TTL and refetches after expiry', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(sampleHistory),
    })
    vi.stubGlobal('fetch', fetchMock)

    await fetchFarmingHistory()
    vi.advanceTimersByTime(FARMING_HISTORY_TTL_MS - 1)
    await fetchFarmingHistory()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    await fetchFarmingHistory()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('invalidates cache on ls-sync event for STORAGE_KEYS.FARMING_RESULTS', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(sampleHistory),
    })
    vi.stubGlobal('fetch', fetchMock)

    await fetchFarmingHistory()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Unrelated ls-sync key should not invalidate
    window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: STORAGE_KEYS.POSSESSION } }))
    await fetchFarmingHistory()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // FARMING_RESULTS ls-sync key invalidates
    window.dispatchEvent(
      new CustomEvent('ls-sync', { detail: { key: STORAGE_KEYS.FARMING_RESULTS } }),
    )
    await fetchFarmingHistory()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not repopulate cache if invalidated while a fetch is in flight', async () => {
    let resolveFetch!: (value: unknown) => void
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([sampleHistory[0]]),
      })
    vi.stubGlobal('fetch', fetchMock)

    const pending = fetchFarmingHistory()
    invalidateFarmingHistoryCache()
    resolveFetch({ ok: true, json: () => Promise.resolve(sampleHistory) })
    await pending

    const fresh = await fetchFarmingHistory()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fresh).toHaveLength(1)
  })

  it('never fetches when unauthenticated and clears cached history on sign-out', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(sampleHistory),
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result, rerender } = renderHook(() => useFarmingHistory())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.historyCount).toBe(2)

    // Sign out
    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    rerender()
    await waitFor(() => expect(result.current.historyCount).toBe(0))
    expect(result.current.history).toEqual([])

    // Signing back in must refetch instead of reading stale pre-sign-out cache
    mockSession.mockReturnValue({ data: { user: { id: 'u2' } }, status: 'authenticated' })
    rerender()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })
})
