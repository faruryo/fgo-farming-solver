// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'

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

vi.mock('../farming/FarmingHistoryChart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../farming/FarmingHistoryChart')>()
  return {
    ...actual,
    FarmingHistoryChart: () => <div data-testid="farming-history-chart" />,
  }
})

import { FarmingWizard } from './FarmingWizard'
import { HistoryGraph } from './HistoryGraph'
import { __resetFarmingHistoryCacheForTest } from '../../hooks/use-farming-history'

beforeEach(() => {
  localStorage.clear()
  __resetFarmingHistoryCacheForTest()
  mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FarmingWizard and HistoryGraph history sharing', () => {
  it('FarmingWizard never fetches /api/farming/results/[id] and shares /api/farming/history with HistoryGraph', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULTS, '/farming/results/local-1')

    const fetchMock = vi.fn((url: string) => {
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
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const { getByTestId } = render(
      <>
        <FarmingWizard />
        <HistoryGraph />
      </>,
    )

    await waitFor(() => expect(getByTestId('farming-history-chart')).toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/farming/history')
  })
})
