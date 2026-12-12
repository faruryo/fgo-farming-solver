// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { __resetDropsCacheForTest } from '../../hooks/use-drops'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}))

const mockSession = vi.fn().mockReturnValue({ data: null, status: 'unauthenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

vi.mock('../../hooks/use-material-catalog', () => ({
  loadMaterialCatalog: vi.fn(() => new Promise(() => {})),
}))

vi.mock('../../hooks/use-progress-report', () => ({
  useProgressReport: () => ({ current: null, loading: false }),
}))

vi.mock('../../hooks/use-spot-icons', () => ({
  useSpotIcons: () => ({}),
}))

vi.mock('../farming/FarmingHistoryChart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../farming/FarmingHistoryChart')>()
  return {
    ...actual,
    FarmingHistoryChart: ({ history }: { history: { id: string }[] }) => (
      <div data-testid="farming-history-chart">chart:{history.length}</div>
    ),
  }
})

import {
  DashboardDataProvider,
  useDashboardFarmingContext,
} from './DashboardDataProvider'
import { useDashboardMeta } from '../../hooks/use-dashboard-meta'
import { useRecentResult } from '../../hooks/use-recent-result'
import { HistoryGraph } from './HistoryGraph'
import { CampaignSection } from './CampaignSection'
import HomePage from '../../app/page'

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
}

const createDeferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const jsonResponse = (body: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 500,
  json: () => Promise.resolve(body),
})

const sampleHistory = [
  {
    id: 'history-1',
    objective: 'ap',
    total_ap: 120,
    total_lap: 6,
    created_at: '2026-10-02T00:00:00Z',
  },
  {
    id: 'history-2',
    objective: 'ap',
    total_ap: 200,
    total_lap: 10,
    created_at: '2026-10-01T00:00:00Z',
  },
]

const sampleMeta = {
  events: [
    {
      id: 9001,
      name: 'ストーム・ポッド消費なしキャンペーン',
      banner: '',
      type: 'questCampaign',
      startedAt: 1700000000,
      endedAt: 1900000000,
      shopFinishedAt: 0,
      drops: [],
      campaigns: [{ target: 'questUseItem', calcType: 'multiply', value: 0 }],
    },
  ],
  gachas: [],
  recentServants: [],
  updatedAt: 1700000000,
  availableLotteryEventIds: [],
}

const sampleResult = {
  quests: [{ id: 'quest-1', name: 'ダラス', area: '北米', ap: 21, lap: 10 }],
  items: [{ id: 'item-1', count: 5 }],
  drop_rates: [{ quest_id: 'quest-1', item_id: 'item-1', drop_rate: 0.5 }],
  params: { items: { 'item-1': 5 }, quests: ['quest-1'] },
}

const sampleDrops = {
  items: [{ id: 'item-1', name: '英雄の証', category: '銅素材', atlasId: 6503 }],
  quests: [{ id: 'quest-1', name: 'ダラス', area: '北米', ap: 21 }],
  drop_rates: [{ quest_id: 'quest-1', item_id: 'item-1', drop_rate: 0.5 }],
  campaigns: [],
}

beforeEach(() => {
  localStorage.clear()
  __resetDropsCacheForTest()
  mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('DashboardDataProvider and HomePage deduplication', () => {
  it('fires /api/dashboard-meta, /api/farming/history, and /api/farming/results/[id] once each on authenticated HomePage with stored result ID', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/stored-1')

    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/dashboard-meta') return Promise.resolve(jsonResponse(sampleMeta))
      if (url === '/api/farming/history') return Promise.resolve(jsonResponse(sampleHistory))
      if (url === '/api/farming/results/stored-1') return Promise.resolve(jsonResponse(sampleResult))
      if (url === '/api/drops') return Promise.resolve(jsonResponse(sampleDrops))
      return Promise.resolve(jsonResponse({}, false))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<HomePage />)

    await waitFor(() => {
      expect(screen.getByTestId('farming-history-chart')).toHaveTextContent('chart:2')
    })

    const urls = fetchMock.mock.calls.map(([url]) => url)
    expect(urls.filter((u) => u === '/api/dashboard-meta')).toHaveLength(1)
    expect(urls.filter((u) => u === '/api/farming/history')).toHaveLength(1)
    expect(urls.filter((u) => u === '/api/farming/results/stored-1')).toHaveLength(1)
  })

  it('fires /api/dashboard-meta, /api/farming/history, and /api/farming/results/[storedId] concurrently in Wave 1', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/stored-1')

    const metaDeferred = createDeferred<ReturnType<typeof jsonResponse>>()
    const historyDeferred = createDeferred<ReturnType<typeof jsonResponse>>()
    const resultDeferred = createDeferred<ReturnType<typeof jsonResponse>>()

    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/dashboard-meta') return metaDeferred.promise
      if (url === '/api/farming/history') return historyDeferred.promise
      if (url === '/api/farming/results/stored-1') return resultDeferred.promise
      return Promise.resolve(jsonResponse({}, false))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <DashboardDataProvider>
        <div>child</div>
      </DashboardDataProvider>,
    )

    // Before ANY promise resolves, all three Wave 1 requests must already be in flight.
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([url]) => url)
      expect(urls).toContain('/api/dashboard-meta')
      expect(urls).toContain('/api/farming/history')
      expect(urls).toContain('/api/farming/results/stored-1')
    })

    await act(async () => {
      metaDeferred.resolve(jsonResponse(sampleMeta))
      historyDeferred.resolve(jsonResponse(sampleHistory))
      resultDeferred.resolve(jsonResponse(sampleResult))
    })
  })

  it('fetches history[0].id in Wave 2 when localStorage has no stored result ID', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })

    const historyDeferred = createDeferred<ReturnType<typeof jsonResponse>>()
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/dashboard-meta') return Promise.resolve(jsonResponse(sampleMeta))
      if (url === '/api/farming/history') return historyDeferred.promise
      if (url === '/api/farming/results/history-1') return Promise.resolve(jsonResponse(sampleResult))
      return Promise.resolve(jsonResponse({}, false))
    })
    vi.stubGlobal('fetch', fetchMock)

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <DashboardDataProvider>{children}</DashboardDataProvider>
    )
    const { result } = renderHook(() => useRecentResult(), { wrapper })

    await waitFor(() => {
      expect(fetchMock.mock.calls.map(([url]) => url)).toContain('/api/farming/history')
    })
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain('/api/farming/results/history-1')

    await act(async () => {
      historyDeferred.resolve(jsonResponse(sampleHistory))
    })

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.historyCount).toBe(2)
    expect(result.current.result).toEqual(sampleResult)
  })

  it('clears history state and avoids calling /api/farming/history when transitioning from authenticated to unauthenticated', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })

    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/dashboard-meta') return Promise.resolve(jsonResponse(sampleMeta))
      if (url === '/api/farming/history') return Promise.resolve(jsonResponse(sampleHistory))
      if (url === '/api/farming/results/history-1') return Promise.resolve(jsonResponse(sampleResult))
      return Promise.resolve(jsonResponse({}, false))
    })
    vi.stubGlobal('fetch', fetchMock)

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <DashboardDataProvider>{children}</DashboardDataProvider>
    )
    const { result, rerender } = renderHook(() => useDashboardFarmingContext(), { wrapper })

    await waitFor(() => expect(result.current?.loading).toBe(false))
    expect(result.current?.history).toHaveLength(2)
    expect(result.current?.historyCount).toBe(2)
    expect(result.current?.result).toEqual(sampleResult)

    fetchMock.mockClear()
    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    rerender()

    await waitFor(() => expect(result.current?.loading).toBe(false))
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain('/api/farming/history')
    expect(result.current?.history).toEqual([])
    expect(result.current?.historyCount).toBe(0)
    expect(result.current?.result).toBeNull()
  })

  it('does not re-render farming-only consumers when dashboard-meta resolves', async () => {
    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    const metaDeferred = createDeferred<ReturnType<typeof jsonResponse>>()

    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/dashboard-meta') return metaDeferred.promise
      return Promise.resolve(jsonResponse({}, false))
    })
    vi.stubGlobal('fetch', fetchMock)

    const onRender = vi.fn()
    const FarmingOnlyConsumer: React.FC<{ readonly onRender: () => void }> = ({
      onRender: notifyRender,
    }) => {
      notifyRender()
      const ctx = useDashboardFarmingContext()
      return <div data-testid="farming-loading">{String(ctx?.loading)}</div>
    }

    render(
      <DashboardDataProvider>
        <FarmingOnlyConsumer onRender={onRender} />
      </DashboardDataProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('farming-loading')).toHaveTextContent('false')
    })
    const rendersBeforeMeta = onRender.mock.calls.length

    await act(async () => {
      metaDeferred.resolve(jsonResponse(sampleMeta))
    })

    expect(onRender).toHaveBeenCalledTimes(rendersBeforeMeta)
  })
})

describe('Standalone fallbacks outside DashboardDataProvider', () => {
  it('useDashboardMeta fetches /api/dashboard-meta directly when rendered outside DashboardDataProvider', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/dashboard-meta') return Promise.resolve(jsonResponse(sampleMeta))
      return Promise.resolve(jsonResponse({}, false))
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useDashboardMeta())

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(fetchMock).toHaveBeenCalledWith('/api/dashboard-meta')
    expect(result.current.data).toEqual(sampleMeta)
  })

  it('useRecentResult fetches directly when rendered outside DashboardDataProvider', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/stored-1')
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/farming/results/stored-1') return Promise.resolve(jsonResponse(sampleResult))
      return Promise.resolve(jsonResponse({}, false))
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useRecentResult())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(fetchMock).toHaveBeenCalledWith('/api/farming/results/stored-1')
    expect(result.current.result).toEqual(sampleResult)
  })

  it('HistoryGraph fetches /api/farming/history directly when rendered outside DashboardDataProvider', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/farming/history') return Promise.resolve(jsonResponse(sampleHistory))
      return Promise.resolve(jsonResponse({}, false))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<HistoryGraph />)

    await waitFor(() => {
      expect(screen.getByTestId('farming-history-chart')).toHaveTextContent('chart:2')
    })
    expect(fetchMock).toHaveBeenCalledWith('/api/farming/history')
  })

  it('CampaignSection does not mount CampaignDetailDialog or fetch dashboard-meta while closed', () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(sampleMeta)))
    vi.stubGlobal('fetch', fetchMock)

    render(<CampaignSection events={sampleMeta.events} />)

    expect(screen.getByText('開催中のキャンペーン')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
