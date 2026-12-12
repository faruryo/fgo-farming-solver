// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import {
  DASHBOARD_META_TTL_MS,
  __resetDashboardMetaCacheForTest,
  fetchDashboardMeta,
  useDashboardMeta,
} from './use-dashboard-meta'
import { isCacheFresh } from '../lib/cache-ttl'

const sampleMeta = {
  events: [],
  gachas: [],
  updatedAt: 100,
  availableLotteryEventIds: [80500],
}

beforeEach(() => {
  __resetDashboardMetaCacheForTest()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('isCacheFresh', () => {
  it('handles null, within TTL, exact boundary, and expired timestamps', () => {
    expect(isCacheFresh(null, 5000, 1000)).toBe(false)
    expect(isCacheFresh(1000, 5000, 5999)).toBe(true)
    expect(isCacheFresh(1000, 5000, 6000)).toBe(false)
    expect(isCacheFresh(1000, 5000, 7000)).toBe(false)
  })
})

describe('useDashboardMeta module cache', () => {
  it('concurrent callers share a single /api/dashboard-meta request', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(sampleMeta),
    })
    vi.stubGlobal('fetch', fetchMock)

    const h1 = renderHook(() => useDashboardMeta())
    const h2 = renderHook(() => useDashboardMeta())

    await waitFor(() => expect(h1.result.current.isLoading).toBe(false))
    await waitFor(() => expect(h2.result.current.isLoading).toBe(false))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/dashboard-meta')
    expect(h1.result.current.data).toEqual(sampleMeta)
    expect(h2.result.current.data).toEqual(sampleMeta)
  })

  it('reuses cached data within 5-minute TTL and refetches after TTL expires', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ...sampleMeta, updatedAt: 1 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ...sampleMeta, updatedAt: 2 }),
      })
    vi.stubGlobal('fetch', fetchMock)

    const first = await fetchDashboardMeta()
    expect(first.updatedAt).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(DASHBOARD_META_TTL_MS - 1)
    const cached = await fetchDashboardMeta()
    expect(cached.updatedAt).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    const refetched = await fetchDashboardMeta()
    expect(refetched.updatedAt).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('resets the cache on failed fetch so subsequent callers can retry', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(sampleMeta),
      })
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchDashboardMeta()).rejects.toThrow('Failed to fetch dashboard meta')

    const retried = await fetchDashboardMeta()
    expect(retried).toEqual(sampleMeta)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
