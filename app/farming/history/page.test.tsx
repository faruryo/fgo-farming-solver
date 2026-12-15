// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}))

const mockSession = vi.fn().mockReturnValue({ data: null, status: 'unauthenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

import HistoryPage from './page'

const stubFetch = () => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve([]),
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => {
  mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('/farming/history', () => {
  it('does not fetch history when unauthenticated and shows a login prompt linking to /cloud', async () => {
    const fetchMock = stubFetch()

    render(<HistoryPage />)

    expect(screen.getByText(/計算履歴はログインすると使えます/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ログインする' })).toHaveAttribute('href', '/cloud')
    await new Promise((r) => setTimeout(r, 0))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not fetch history while the session is being checked', async () => {
    mockSession.mockReturnValue({ data: null, status: 'loading' })
    const fetchMock = stubFetch()

    render(<HistoryPage />)

    await new Promise((r) => setTimeout(r, 0))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByText(/計算履歴はログインすると使えます/)).not.toBeInTheDocument()
  })

  it('fetches history when authenticated', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    const fetchMock = stubFetch()

    render(<HistoryPage />)

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/farming/history'))
    expect(await screen.findByText('履歴がありません')).toBeInTheDocument()
    expect(screen.queryByText(/計算履歴はログインすると使えます/)).not.toBeInTheDocument()
  })

  it('shows a partial-solve badge on partial rows while keeping them in the history table', async () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve([
          {
            id: 'partial-1',
            objective: 'both',
            total_ap: 7400,
            total_lap: 235,
            quest_selection: null,
            stock_included: null,
            batch_id: null,
            skipped_items_count: 2,
            created_at: '2026-11-28T12:00:00Z',
          },
          {
            id: 'full-1',
            objective: 'both',
            total_ap: 30400,
            total_lap: 980,
            quest_selection: null,
            stock_included: null,
            batch_id: null,
            skipped_items_count: 0,
            created_at: '2026-11-20T12:00:00Z',
          },
        ]),
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<HistoryPage />)

    expect(await screen.findByText('7,400')).toBeInTheDocument()
    expect(screen.getByText('30,400')).toBeInTheDocument()
    expect(screen.getAllByText('一部素材を除外')).toHaveLength(1)
  })
})
