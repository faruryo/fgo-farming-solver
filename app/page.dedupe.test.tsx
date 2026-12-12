// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

const mockSession = vi.fn().mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

// Mock non-target visual/chart leaf widgets so HomePage mounts all real dashboard hooks
vi.mock('../components/common/PossessionModal', () => ({ PossessionModal: () => null }))
vi.mock('../components/dashboard/ProgressSection', () => ({ ProgressSection: () => null }))
vi.mock('../components/dashboard/EventSection', () => ({ EventSection: () => null }))
vi.mock('../components/dashboard/GachaSection', () => ({ GachaSection: () => null }))
vi.mock('../components/dashboard/RecentServantSection', () => ({ RecentServantSection: () => null }))
vi.mock('../components/farming/FarmingHistoryChart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/farming/FarmingHistoryChart')>()
  return {
    ...actual,
    FarmingHistoryChart: () => <div data-testid="farming-history-chart" />,
  }
})
vi.mock('../components/todo/TodoWidget', () => ({
  TodoWidget: () => {
    // Exercise useDashboardMeta inside TodoWidget's hook chain (via useTodoTasks)
    useDashboardMeta()
    return null
  },
}))

import HomePage from './page'
import { useDashboardMeta, __resetDashboardMetaCacheForTest } from '../hooks/use-dashboard-meta'
import { __resetDropsCacheForTest } from '../hooks/use-drops'
import { __resetFarmingHistoryCacheForTest } from '../hooks/use-farming-history'
import { __resetRecentResultCacheForTest } from '../hooks/use-recent-result'

beforeEach(() => {
  localStorage.clear()
  __resetDashboardMetaCacheForTest()
  __resetDropsCacheForTest()
  __resetFarmingHistoryCacheForTest()
  __resetRecentResultCacheForTest()
  mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('HomePage request deduplication', () => {
  it('fires each of /api/dashboard-meta, /api/farming/history, and /api/farming/results/[id] at most once on authenticated load', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/local-1')

    const fetchMock = vi.fn((url: string) => {
      if (url === '/api/dashboard-meta') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              events: [
                {
                  id: 90001,
                  name: 'AP半減キャンペーン',
                  type: 'questCampaign',
                  startedAt: 1,
                  endedAt: 9999999999,
                  campaigns: [{ target: 'ap', value: 500 }],
                },
              ],
              recentServants: [],
              gachas: [],
              updatedAt: 1,
              availableLotteryEventIds: [],
            }),
        })
      }
      if (url === '/api/drops') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ items: [], quests: [], drop_rates: [], campaigns: [] }),
        })
      }
      if (url === '/api/farming/history') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve([
              { id: 'h1', objective: 'ap', total_ap: 100, total_lap: 3, created_at: '2026-01-01 00:00:00' },
              { id: 'h2', objective: 'ap', total_ap: 200, total_lap: 6, created_at: '2026-01-02 00:00:00' },
            ]),
        })
      }
      if (url === '/api/farming/results/local-1') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              id: 'local-1',
              items: [],
              quests: [],
              drop_rates: [],
              params: { items: {}, quests: [] },
            }),
        })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
    vi.stubGlobal('fetch', fetchMock)

    const { getByTestId } = render(<HomePage />)

    await waitFor(() => expect(getByTestId('farming-history-chart')).toBeInTheDocument())
    // Wait for all microtasks/effects to settle
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([u]) => u)
      expect(urls.filter((u) => u === '/api/dashboard-meta')).toHaveLength(1)
      expect(urls.filter((u) => u === '/api/farming/history')).toHaveLength(1)
      expect(urls.filter((u) => u === '/api/farming/results/local-1')).toHaveLength(1)
    })
  })
})
