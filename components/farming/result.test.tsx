// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Page, type PageProps } from './result'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string, options?: Record<string, string | number>) => {
      const template = fallback ?? _key
      if (!options) return template
      const entries = new Map(Object.entries(options))
      return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
        const val = entries.get(k)
        return val !== undefined ? String(val) : `{{${k}}}`
      })
    },
  }),
}))

const mockSession = vi.fn().mockReturnValue({ data: null, status: 'unauthenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

vi.mock('../dashboard/HistoryGraph', () => ({
  HistoryGraph: () => <div data-testid="history-graph">HistoryGraph</div>,
}))

vi.mock('./tweet-intent', () => ({
  TweetIntent: () => <div data-testid="tweet-intent">TweetIntent</div>,
}))

const mockToastError = vi.fn()
vi.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
  },
}))

const mockResult = {
  items: [
    {
      id: '100',
      category: '金素材',
      name: '灯火の焔',
      largeCategory: '強化素材',
      shortName: '灯火',
      count: 5,
    },
  ],
  quests: [
    { id: '1A01', section: '1章', area: 'エリアA', name: 'クエスト1', ap: 10, lap: 5 },
  ],
  drop_rates: [
    { quest_id: '1A01', quest_name: 'クエスト1', item_id: '100', item_name: '灯火の焔', drop_rate: 0.5 },
  ],
  total_ap: 50,
  total_lap: 5,
  params: { objective: 'both', items: { '100': 5 }, quests: ['1A01'] },
}

const defaultProps: PageProps = {
  apResult: mockResult,
  lapResult: mockResult,
  createdAt: '2026-09-27T00:00:00.000Z',
  isOwner: false,
  isPublic: true,
  resultId: 'res-test-123',
}

describe('components/farming/result Page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('hides the history button and graph when unauthenticated', () => {
    render(<Page {...defaultProps} />)
    expect(screen.queryByRole('link', { name: '計算履歴' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('history-graph')).not.toBeInTheDocument()
  })

  it('hides the history button and graph while the session is being checked', () => {
    mockSession.mockReturnValue({ data: null, status: 'loading' })
    render(<Page {...defaultProps} />)
    expect(screen.queryByRole('link', { name: '計算履歴' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('history-graph')).not.toBeInTheDocument()
  })

  it('renders the history button and graph when authenticated', () => {
    mockSession.mockReturnValue({ data: { user: { id: 'u1' } }, status: 'authenticated' })
    render(<Page {...defaultProps} />)
    expect(screen.getByRole('link', { name: '計算履歴' })).toHaveAttribute('href', '/farming/history')
    expect(screen.getByTestId('history-graph')).toBeInTheDocument()
  })

  it('renders TweetIntent when isPublic is true', () => {
    render(<Page {...defaultProps} isPublic={true} />)
    expect(screen.getByTestId('tweet-intent')).toBeInTheDocument()
  })

  it('hides TweetIntent when isPublic is false', () => {
    render(<Page {...defaultProps} isPublic={false} />)
    expect(screen.queryByTestId('tweet-intent')).not.toBeInTheDocument()
  })

  it('does NOT render visibility switch when user is NOT the owner', () => {
    render(<Page {...defaultProps} isOwner={false} />)
    expect(screen.queryByRole('switch', { name: '公開・非公開の切り替え' })).not.toBeInTheDocument()
  })

  it('renders visibility switch and badge when user is the owner', () => {
    render(<Page {...defaultProps} isOwner={true} isPublic={true} />)
    const toggle = screen.getByRole('switch', { name: '公開・非公開の切り替え' })
    expect(toggle).toBeInTheDocument()
    expect(toggle).toBeChecked()
    expect(screen.getByText('公開中')).toBeInTheDocument()
  })

  it('calls PATCH /api/farming/results/[id] when owner toggles visibility', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, isPublic: false }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()

    render(<Page {...defaultProps} isOwner={true} isPublic={true} />)

    const toggle = screen.getByRole('switch', { name: '公開・非公開の切り替え' })
    await user.click(toggle)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/farming/results/res-test-123',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ isPublic: false }),
      })
    )

    // After toggling to private, TweetIntent should disappear
    await waitFor(() => {
      expect(screen.queryByTestId('tweet-intent')).not.toBeInTheDocument()
      expect(screen.getByText('非公開')).toBeInTheDocument()
    })
  })

  it('rolls back visibility state and shows error toast when PATCH fails', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()

    render(<Page {...defaultProps} isOwner={true} isPublic={true} />)

    const toggle = screen.getByRole('switch', { name: '公開・非公開の切り替え' })
    expect(toggle).toBeChecked()

    await user.click(toggle)

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('公開設定の更新に失敗しました')
      expect(toggle).toBeChecked()
      expect(screen.getByText('公開中')).toBeInTheDocument()
    })
  })

  it('does not render skipped-items banner when there are no skipped items', () => {
    render(<Page {...defaultProps} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renders skipped-items warning banner with localized names and required counts on partial solve', () => {
    const partialResult = {
      ...mockResult,
      params: { objective: 'both', items: { '100': 5, '200': 10 }, quests: ['1A01'] },
      skipped_items: ['200'],
      skippedItems: [{ id: '200', name: '太陽皮' }],
    }
    render(<Page {...defaultProps} apResult={partialResult} lapResult={partialResult} />)

    const alert = screen.getByRole('alert')
    expect(alert).toBeInTheDocument()
    expect(screen.getByText('計算から除外されたアイテムがあります')).toBeInTheDocument()
    expect(
      screen.getByText('選択したクエストでドロップしないため、以下のアイテムを除外して計算しました。')
    ).toBeInTheDocument()
    expect(screen.getByText('太陽皮 (必要数: 10)')).toBeInTheDocument()
  })

  it('renders all-skipped explanation and skipped-items banner when all requested items were skipped', () => {
    const emptySkippedResult = {
      ...mockResult,
      items: [],
      quests: [],
      drop_rates: [],
      total_ap: 0,
      total_lap: 0,
      params: { objective: 'both', items: { '200': 10, '201': 3 }, quests: ['1A01'] },
      skipped_items: ['200', '201'],
      skippedItems: [
        { id: '200', name: '太陽皮' },
        { id: '201', name: '黒曜鋭刃' },
      ],
    }
    render(
      <Page {...defaultProps} apResult={emptySkippedResult} lapResult={emptySkippedResult} />
    )

    expect(screen.getByText('結果が見つかりませんでした')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(
      screen.getByText(
        '選択したクエストでドロップする対象アイテムがなかったため、以下のアイテムが計算から除外されました。'
      )
    ).toBeInTheDocument()
    expect(screen.getByText('太陽皮 (必要数: 10)')).toBeInTheDocument()
    expect(screen.getByText('黒曜鋭刃 (必要数: 3)')).toBeInTheDocument()
  })

  it('falls back to raw item IDs when legacy saved result has skipped_items without resolved names', () => {
    const legacyWithRawIds = {
      ...mockResult,
      params: { objective: 'ap', items: { '100': 5, legacy_item_id: 7 }, quests: ['1A01'] },
      skipped_items: ['legacy_item_id'],
    }
    render(
      <Page
        legacyResult={legacyWithRawIds}
        createdAt="2026-09-27T00:00:00.000Z"
        isOwner={false}
        isPublic={true}
        resultId="res-legacy-1"
      />
    )

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('legacy_item_id (必要数: 7)')).toBeInTheDocument()
  })

  it('renders generic empty message without alert for legacy empty result without skipped_items', () => {
    const legacyEmpty = {
      ...mockResult,
      items: [],
      quests: [],
      drop_rates: [],
      total_ap: 0,
      total_lap: 0,
    }
    render(
      <Page
        legacyResult={legacyEmpty}
        createdAt="2026-09-27T00:00:00.000Z"
        isOwner={false}
        isPublic={true}
        resultId="res-legacy-empty"
      />
    )

    expect(screen.getByText('結果が見つかりませんでした')).toBeInTheDocument()
    expect(
      screen.getByText('新しく追加された素材のためドロップ率のデータがない場合などがあります。')
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('displays Storm Pod count, estimated days, and pod indicator for pod quests (including legacy results without total_pods)', () => {
    const legacyPodResult = {
      ...mockResult,
      quests: [
        {
          id: 'OC01',
          section: 'OC',
          area: 'オーディール・コール',
          name: '白紙化地球クエスト',
          ap: 40,
          lap: 9,
        },
      ],
      drop_rates: [
        {
          quest_id: 'OC01',
          quest_name: '白紙化地球クエスト',
          item_id: '100',
          item_name: '灯火の焔',
          drop_rate: 1.0,
        },
      ],
      total_ap: 360,
      total_lap: 9,
      params: { objective: 'ap', items: { '100': 9 }, quests: ['OC01'] },
    }
    render(
      <Page
        legacyResult={legacyPodResult}
        createdAt="2026-09-27T00:00:00.000Z"
        isOwner={false}
        isPublic={true}
        resultId="res-legacy-pod"
      />
    )

    expect(screen.getByText('ポッド消費')).toBeInTheDocument()
    expect(screen.getByText('目安日数')).toBeInTheDocument()
    expect(screen.getByLabelText('ポッド消費')).toBeInTheDocument()
  })

  it('displays rounding notice when pod_budget_exceeded_by_rounding is true', () => {
    const roundingResult = {
      ...mockResult,
      quests: [
        {
          id: 'OC01',
          section: 'OC',
          area: 'オーディール・コール',
          name: '白紙化地球クエスト',
          ap: 40,
          lap: 4,
        },
      ],
      drop_rates: [
        {
          quest_id: 'OC01',
          quest_name: '白紙化地球クエスト',
          item_id: '100',
          item_name: '灯火の焔',
          drop_rate: 1.0,
        },
      ],
      total_ap: 160,
      total_lap: 4,
      total_pods: 4,
      pod_budget_exceeded_by_rounding: true,
      params: { objective: 'ap', items: { '100': 4 }, quests: ['OC01'], maxPods: 3 },
    }
    render(
      <Page
        legacyResult={roundingResult}
        createdAt="2026-09-27T00:00:00.000Z"
        isOwner={false}
        isPublic={true}
        resultId="res-rounding"
      />
    )

    expect(
      screen.getByText('周回数の切り上げによりポッド消費が上限を超えています')
    ).toBeInTheDocument()
    expect(screen.getByText('ポッド上限 3個')).toBeInTheDocument()
  })

  it('displays Storm Pod budget guidance when empty result has maxPods=0', () => {
    const emptyPodResult = {
      ...mockResult,
      items: [],
      quests: [],
      drop_rates: [],
      total_ap: 0,
      total_lap: 0,
      total_pods: 0,
      params: { objective: 'ap', items: { '100': 5 }, quests: ['OC01'], maxPods: 0 },
    }
    render(
      <Page
        legacyResult={emptyPodResult}
        createdAt="2026-09-27T00:00:00.000Z"
        isOwner={false}
        isPublic={true}
        resultId="res-empty-pod"
      />
    )

    expect(
      screen.getByText('ストーム・ポッドの上限により周回計画を組めませんでした')
    ).toBeInTheDocument()
  })
})
