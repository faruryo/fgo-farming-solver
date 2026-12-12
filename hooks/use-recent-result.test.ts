// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'

const mockSession = vi.fn().mockReturnValue({ data: null, status: 'unauthenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

import { useRecentResult, __resetRecentResultCacheForTest } from './use-recent-result'
import { __resetFarmingHistoryCacheForTest, fetchFarmingHistory } from './use-farming-history'

const localResult = { id: 'local-1', total_ap: 100 }
const historyResult = { id: 'history-1', total_ap: 200 }

const stubFetch = () => {
  const fetchMock = vi.fn((url: string) => {
    if (url === '/api/farming/history') {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve([{ id: 'history-1' }, { id: 'history-2' }]),
      })
    }
    const id = url.split('/api/farming/results/')[1]
    const body = id === 'local-1' ? localResult : historyResult
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const calledUrls = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.map(([url]) => url)

beforeEach(() => {
  localStorage.clear()
  __resetFarmingHistoryCacheForTest()
  __resetRecentResultCacheForTest()
  mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useRecentResult', () => {
  it('fetches nothing and stays loading while the session is being checked', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/local-1')
    mockSession.mockReturnValue({ data: null, status: 'loading' })
    const fetchMock = stubFetch()

    const { result } = renderHook(() => useRecentResult())

    await new Promise((r) => setTimeout(r, 0))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(true)
    expect(result.current.historyCount).toBe(0)
    expect(result.current.result).toBeNull()
  })

  it('reads only the stored result URL when unauthenticated, without fetching history', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/local-1')
    const fetchMock = stubFetch()

    const { result } = renderHook(() => useRecentResult())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(calledUrls(fetchMock)).toEqual(['/api/farming/results/local-1'])
    expect(result.current.result).toEqual(localResult)
    expect(result.current.historyCount).toBe(0)
  })

  it('fetches history when authenticated', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    const fetchMock = stubFetch()

    const { result } = renderHook(() => useRecentResult())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(calledUrls(fetchMock)).toEqual([
      '/api/farming/history',
      '/api/farming/results/history-1',
    ])
    expect(result.current.result).toEqual(historyResult)
    expect(result.current.historyCount).toBe(2)
  })

  it('starts fetching once the session check resolves to authenticated', async () => {
    mockSession.mockReturnValue({ data: null, status: 'loading' })
    const fetchMock = stubFetch()

    const { result, rerender } = renderHook(() => useRecentResult())
    expect(fetchMock).not.toHaveBeenCalled()

    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    rerender()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(calledUrls(fetchMock)).toEqual([
      '/api/farming/history',
      '/api/farming/results/history-1',
    ])
  })

  it('drops history-derived result and count and re-reads only the stored URL after signing out', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    const fetchMock = stubFetch()

    const { result, rerender } = renderHook(() => useRecentResult())
    await waitFor(() => expect(result.current.historyCount).toBe(2))
    expect(result.current.result).toEqual(historyResult)

    // サインアウト後: 端末の結果 URL が無ければ履歴由来の結果は残らない
    fetchMock.mockClear()
    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    rerender()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.result).toBeNull()
    expect(result.current.historyCount).toBe(0)
  })

  it('re-reads from the stored result URL after signing out', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/local-1')
    const fetchMock = stubFetch()

    const { result, rerender } = renderHook(() => useRecentResult())
    await waitFor(() => expect(result.current.historyCount).toBe(2))

    fetchMock.mockClear()
    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    rerender()

    await waitFor(() => expect(result.current.historyCount).toBe(0))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(calledUrls(fetchMock)).toEqual(['/api/farming/results/local-1'])
    expect(result.current.result).toEqual(localResult)
  })

  it('starts /api/farming/history and /api/farming/results/[id] concurrently when a stored result ID exists', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/local-1')

    let resolveHistory!: (value: unknown) => void
    let resolveResult!: (value: unknown) => void
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/farming/history') {
        return new Promise((resolve) => {
          resolveHistory = resolve
        })
      }
      if (url === '/api/farming/results/local-1') {
        return new Promise((resolve) => {
          resolveResult = resolve
        })
      }
      throw new Error(`Unexpected url: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useRecentResult())

    // Both requests must be initiated before either resolves (Wave 1 parallelism).
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/farming/history',
      '/api/farming/results/local-1',
    ])

    resolveHistory({ ok: true, json: () => Promise.resolve([{ id: 'history-1' }, { id: 'history-2' }]) })
    resolveResult({ ok: true, json: () => Promise.resolve(localResult) })

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.historyCount).toBe(2)
    expect(result.current.result).toEqual(localResult)
  })

  it('deduplicates concurrent callers for both history and result fetches', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/local-1')
    const fetchMock = stubFetch()

    const h1 = renderHook(() => useRecentResult())
    const h2 = renderHook(() => useRecentResult())

    await waitFor(() => expect(h1.result.current.loading).toBe(false))
    await waitFor(() => expect(h2.result.current.loading).toBe(false))

    expect(calledUrls(fetchMock)).toEqual([
      '/api/farming/history',
      '/api/farming/results/local-1',
    ])
    expect(h1.result.current.result).toEqual(localResult)
    expect(h2.result.current.result).toEqual(localResult)
  })

  it('clears cached history on sign-out so subsequent fetch does not read stale cache', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    const fetchMock = stubFetch()

    const { result, rerender } = renderHook(() => useRecentResult())
    await waitFor(() => expect(result.current.historyCount).toBe(2))

    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    rerender()
    await waitFor(() => expect(result.current.historyCount).toBe(0))

    fetchMock.mockClear()
    await fetchFarmingHistory()
    expect(calledUrls(fetchMock)).toEqual(['/api/farming/history'])
  })
})
