// @vitest-environment jsdom
//
// Regression test for task 5.4: `/farming` direct access (manual item entry)
// must keep working unchanged now that goSolver no longer routes through
// this page. Also doubles as a check for task 5.5 (no `itemsStock` leaks
// into the submitted request now that the dead `stockItemsParam` code path
// has been removed).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Localized } from '../../lib/get-local-items'
import type { Item, Quest } from '../../interfaces/fgodrop'
import {
  solveCallUrl,
  stubFetch,
  submitButton,
} from '../../lib/farming/solve-request-test-utils'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { saveProgressSnapshot } from '../../lib/progress/snapshot-client'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}))

const mockSession = vi.fn().mockReturnValue({ data: null, status: 'unauthenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

const push = vi.fn()
const replace = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('../../lib/progress/snapshot-client', () => ({
  saveProgressSnapshot: vi.fn().mockResolvedValue(undefined),
}))

import { Index } from './index'

const items: Localized<Item>[] = [
  {
    id: '100',
    category: '金素材',
    name: '灯火の焔',
    largeCategory: '強化素材',
    shortName: '灯火',
  },
]
const quests: Quest[] = [
  { id: '1A01', section: '1章', area: 'エリアA', name: 'クエスト1', ap: 10 },
]

beforeEach(() => {
  localStorage.clear()
  push.mockClear()
  replace.mockClear()
  vi.mocked(saveProgressSnapshot).mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('/farming direct access (5.4 regression)', () => {
  it('disables submit and shows the item-count alert when no counts are entered', async () => {
    render(<Index items={items} quests={quests} />)

    const button = await submitButton()
    expect(button).toBeDisabled()
    expect(
      screen.getByText('集めたいアイテムの数を最低1つ入力してください。')
    ).toBeInTheDocument()
  })

  // #264: 旧形式の入力キーが壊れていても、移行で落ちて画面が真っ白にならない
  it('renders even when the legacy input key holds broken JSON', async () => {
    localStorage.setItem(STORAGE_KEYS.INPUT, '{bad')
    render(<Index items={items} quests={quests} />)

    expect(await submitButton()).toBeInTheDocument()
    expect(localStorage.getItem(STORAGE_KEYS.INPUT)).toBe('{bad')
  })

  async function inputItemCountAndSolve(
    user: ReturnType<typeof userEvent.setup>,
    fetchMock: ReturnType<typeof stubFetch>,
    count = '2'
  ) {
    const countInput = screen.getByRole('spinbutton', { name: /灯火の焔/ })
    await user.clear(countInput)
    await user.type(countInput, count)

    const button = await submitButton()
    await waitFor(() => expect(button).not.toBeDisabled())
    await user.click(button)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    return solveCallUrl(fetchMock)
  }

  it('submits manually entered counts to /api/solve without itemsStock (5.5)', async () => {
    const fetchMock = stubFetch()
    const user = userEvent.setup()

    render(<Index items={items} quests={quests} />)

    const url = await inputItemCountAndSolve(user, fetchMock, '3')
    expect(url.searchParams.get('items')).toBe('100:3')
    expect(url.searchParams.has('itemsStock')).toBe(false)
    expect(url.searchParams.get('isPublic')).toBe('true')
  })

  it('手入力の送信には周回目的が reserve でも stockIncluded が付かない', async () => {
    localStorage.setItem('efficiency/farmingPurpose', JSON.stringify('reserve'))
    const fetchMock = stubFetch()
    const user = userEvent.setup()

    render(<Index items={items} quests={quests} />)

    const url = await inputItemCountAndSolve(user, fetchMock, '3')
    expect(url.searchParams.get('items')).toBe('100:3')
    expect(url.searchParams.has('stockIncluded')).toBe(false)
  })

  function setupAuthenticatedFarming() {
    mockSession.mockReturnValue({
      data: { user: { id: 'test-user', name: 'Tester' } },
      status: 'authenticated',
    })
    const fetchMock = stubFetch()
    const user = userEvent.setup()
    render(<Index items={items} quests={quests} />)
    const toggle = screen.getByRole('switch', { name: /結果を公開する/ })
    return { fetchMock, user, toggle }
  }

  it('allows logged-in user to toggle default visibility to private and submits isPublic=false', async () => {
    const { fetchMock, user, toggle } = setupAuthenticatedFarming()
    expect(toggle).not.toBeDisabled()
    expect(toggle).toBeChecked()

    // Toggle off
    await user.click(toggle)
    expect(toggle).not.toBeChecked()

    const url = await inputItemCountAndSolve(user, fetchMock)
    expect(url.searchParams.get('isPublic')).toBe('false')
  })

  it('disables submit when session status is loading', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULT_DEFAULT_PUBLIC, 'false')
    mockSession.mockReturnValue({
      data: null,
      status: 'loading',
    })
    render(<Index items={items} quests={quests} />)

    const toggle = screen.getByRole('switch', { name: /結果を公開する/ })
    expect(toggle).not.toBeChecked()
    expect(toggle).toHaveAttribute('aria-disabled', 'true')
    expect(
      screen.getByText(/オフにすると、あなた以外には結果が見えない非公開状態で保存されます/)
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/ログインしていない場合、結果は常に公開されます/)
    ).not.toBeInTheDocument()

    const submitBtn = screen.getByRole('button', { name: /周回数を求める/ })
    expect(submitBtn).toBeDisabled()
  })

  it('submits isPublic=true when unauthenticated even if stored defaultPublic is false', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULT_DEFAULT_PUBLIC, 'false')
    mockSession.mockReturnValue({
      data: null,
      status: 'unauthenticated',
    })
    const fetchMock = stubFetch()
    const user = userEvent.setup()

    render(<Index items={items} quests={quests} />)

    const toggle = screen.getByRole('switch', { name: /結果を公開する/ })
    expect(toggle).toBeChecked()
    expect(toggle).toHaveAttribute('aria-disabled', 'true')
    expect(
      screen.getByText(/ログインしていない場合、結果は常に公開されます/)
    ).toBeInTheDocument()

    const url = await inputItemCountAndSolve(user, fetchMock)
    expect(url.searchParams.get('isPublic')).toBe('true')
  })

  it('falls back to defaultPublic=true when stored value is non-boolean like "\\"false\\""', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_RESULT_DEFAULT_PUBLIC, '"false"')
    const { fetchMock, user, toggle } = setupAuthenticatedFarming()

    await waitFor(() => expect(toggle).toBeChecked())

    const url = await inputItemCountAndSolve(user, fetchMock)
    expect(url.searchParams.get('isPublic')).toBe('true')
  })

  describe('progress snapshot after a successful solve', () => {
    const stubSuccessfulSolve = () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 'solve-1', isPublic: true }),
      })
      vi.stubGlobal('fetch', fetchMock)
      return fetchMock
    }

    it('does not save a snapshot when unauthenticated', async () => {
      mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
      const fetchMock = stubSuccessfulSolve()
      const user = userEvent.setup()
      render(<Index items={items} quests={quests} />)

      await inputItemCountAndSolve(user, fetchMock)
      await waitFor(() => expect(push).toHaveBeenCalledWith('/farming/results/solve-1'))
      expect(saveProgressSnapshot).not.toHaveBeenCalled()
    })

    it('saves a snapshot when authenticated', async () => {
      mockSession.mockReturnValue({
        data: { user: { id: 'test-user', name: 'Tester' } },
        status: 'authenticated',
      })
      const fetchMock = stubSuccessfulSolve()
      const user = userEvent.setup()
      render(<Index items={items} quests={quests} />)

      await inputItemCountAndSolve(user, fetchMock)
      await waitFor(() => expect(push).toHaveBeenCalledWith('/farming/results/solve-1'))
      expect(saveProgressSnapshot).toHaveBeenCalledTimes(1)
    })
  })

  describe('Storm Pod budget control', () => {
    it('forwards maxPods=9 when 9-pod preset is selected and persists to localStorage', async () => {
      const fetchMock = stubFetch()
      const user = userEvent.setup()

      render(<Index items={items} quests={quests} />)

      await user.click(screen.getByRole('button', { name: '手持ち上限 (9)' }))
      const url = await inputItemCountAndSolve(user, fetchMock, '3')
      expect(url.searchParams.get('maxPods')).toBe('9')
      expect(localStorage.getItem(STORAGE_KEYS.FARMING_MAX_PODS)).toBe('9')
    })

    it('forwards maxPods=0 when no-pods preset is selected', async () => {
      const fetchMock = stubFetch()
      const user = userEvent.setup()

      render(<Index items={items} quests={quests} />)

      await user.click(screen.getByRole('button', { name: '使わない (0)' }))
      const url = await inputItemCountAndSolve(user, fetchMock, '3')
      expect(url.searchParams.get('maxPods')).toBe('0')
    })

    it('falls back safely when stored farming/maxPods is corrupted', async () => {
      localStorage.setItem(STORAGE_KEYS.FARMING_MAX_PODS, '"corrupt"')
      const fetchMock = stubFetch()
      const user = userEvent.setup()

      render(<Index items={items} quests={quests} />)

      const url = await inputItemCountAndSolve(user, fetchMock, '3')
      expect(url.searchParams.has('maxPods')).toBe(false)
    })
  })
})
