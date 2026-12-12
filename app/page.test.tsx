// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}))

const mockSession = vi.fn().mockReturnValue({ data: null, status: 'unauthenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

const mockDashboardMeta = vi.fn().mockReturnValue({
  data: { events: [], recentServants: [], gachas: [] },
  isLoading: false,
})
vi.mock('../hooks/use-dashboard-meta', () => ({
  useDashboardMeta: () => mockDashboardMeta(),
}))
vi.mock('../hooks/use-drops', () => ({
  useDrops: () => ({ items: [], isLoading: false }),
}))

vi.mock('../components/common/PossessionModal', () => ({ PossessionModal: () => null }))
vi.mock('../components/dashboard/EventSection', () => ({
  EventSection: () => <div data-testid="event-section" />,
}))
vi.mock('../components/dashboard/CampaignSection', () => ({
  CampaignSection: () => <div data-testid="campaign-section" />,
}))
vi.mock('../components/dashboard/GachaSection', () => ({
  GachaSection: () => <div data-testid="gacha-section" />,
}))
vi.mock('../components/dashboard/RecentServantSection', () => ({
  RecentServantSection: () => <div data-testid="recent-servant-section" />,
}))
vi.mock('../components/dashboard/ProgressSection', () => ({
  ProgressSection: () => <div data-testid="progress-section" />,
}))
vi.mock('../components/dashboard/RecommendedQuest', () => ({
  RecommendedQuest: () => <div data-testid="recommended-quest" />,
}))
vi.mock('../components/dashboard/FarmingWizard', () => ({
  FarmingWizard: () => <div data-testid="farming-wizard" />,
}))
vi.mock('../components/dashboard/NearGoalSection', () => ({
  NearGoalSection: () => <div data-testid="near-goal-section" />,
}))
vi.mock('../components/todo/TodoWidget', () => ({ TodoWidget: () => null }))
vi.mock('../components/dashboard/HistoryGraph', () => ({
  HistoryGraph: () => <div data-testid="history-graph">HistoryGraph</div>,
}))

import HomePage from './page'

beforeEach(() => {
  mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
  mockDashboardMeta.mockReturnValue({
    data: { events: [], recentServants: [], gachas: [] },
    isLoading: false,
  })
})

describe('dashboard', () => {
  it('hides the history link and graph when unauthenticated', () => {
    render(<HomePage />)
    expect(screen.queryByRole('link', { name: '計算履歴' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('history-graph')).not.toBeInTheDocument()
  })

  it('hides the history link and graph while the session is being checked', () => {
    mockSession.mockReturnValue({ data: null, status: 'loading' })
    render(<HomePage />)
    expect(screen.queryByRole('link', { name: '計算履歴' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('history-graph')).not.toBeInTheDocument()
  })

  it('renders the history link and graph when authenticated', () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    render(<HomePage />)
    expect(screen.getByRole('link', { name: '計算履歴' })).toHaveAttribute('href', '/farming/history')
    expect(screen.getByTestId('history-graph')).toBeInTheDocument()
  })

  it('mounts Wave 1 widgets immediately while dashboardMeta is still loading', () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    mockDashboardMeta.mockReturnValue({ data: null, isLoading: true })
    render(<HomePage />)

    expect(screen.getByTestId('farming-wizard')).toBeInTheDocument()
    expect(screen.getByTestId('near-goal-section')).toBeInTheDocument()
    expect(screen.getByTestId('recommended-quest')).toBeInTheDocument()
    expect(screen.getByTestId('history-graph')).toBeInTheDocument()
    expect(screen.getByTestId('progress-section')).toBeInTheDocument()

    expect(screen.queryByTestId('event-section')).not.toBeInTheDocument()
    expect(screen.queryByTestId('campaign-section')).not.toBeInTheDocument()
    expect(screen.queryByTestId('recent-servant-section')).not.toBeInTheDocument()
    expect(screen.queryByTestId('gacha-section')).not.toBeInTheDocument()
  })
})
