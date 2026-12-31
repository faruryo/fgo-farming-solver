// @vitest-environment jsdom
//
// Integration tests for the direct-submit `goSolver` flow that
// components/material/result.tsx owns: goal A/B query building (unchanged
// algorithm, just the transport), excluded-quest wiring into `quests=`, the
// stock-only (goal A empty) single-item submission decision, and the
// validation guards that block submission.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { EnrichedItem } from '../../lib/get-items'
import type { Quest } from '../../interfaces/fgodrop'
import {
  solveCallUrl,
  stubFetch,
  submitButton,
} from '../../lib/farming/solve-request-test-utils'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'

vi.mock('react-i18next', async () => (await import('../i18n-test-utils')).translationMock())

const push = vi.fn()
const search = vi.hoisted(() => ({ query: '' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(search.query),
}))

const mockSession = vi.fn().mockReturnValue({ data: null, status: 'unauthenticated' })
vi.mock('next-auth/react', () => ({
  useSession: () => mockSession(),
}))

vi.mock('../common/StockTargetSettings', () => ({
  StockTargetSettings: () => <div>stock-target-settings</div>,
}))
vi.mock('../common/possession-import/PossessionImportDialog', () => ({
  PossessionImportDialog: () => null,
}))
vi.mock('./material-selection-advisor', () => ({
  MaterialSelectionAdvisor: ({ onPossessionChange }: { onPossessionChange: (id: string, value: number) => void }) => (
    <button
      type="button"
      onClick={() => {
        onPossessionChange('100', 16)
        onPossessionChange('10115', 4)
      }}
    >
      advisor
    </button>
  ),
}))
vi.mock('../../lib/progress/snapshot-client', () => ({
  saveProgressSnapshot: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../hooks/use-material-catalog', () => ({ loadMaterialCatalog: vi.fn() }))

import { saveProgressSnapshot } from '../../lib/progress/snapshot-client'
import { loadMaterialCatalog } from '../../hooks/use-material-catalog'
import { createChaldeaState } from '../../hooks/create-chaldea-state'
import type { MaterialsForServants } from '../../lib/get-materials'
import type { MaterialCatalogV1 } from '../../lib/material-catalog'
import { catalogOf, seedServantNeed, servantNeedOf } from '../../hooks/required-materials-test-utils'
import { Result } from './result'

const catalogMock = vi.mocked(loadMaterialCatalog)

/** 移行後の端末: 育成ぶんが amounts になるサーヴァントの状態と育成ぶんを置き、その素材データを返させる。 */
const seedNeed = (amounts: Record<string, number>) => {
  catalogMock.mockResolvedValue(seedServantNeed(amounts))
}

// gold, largeCategory 強化素材(normal group) → DEFAULT_STOCK_BUFFER.normal.gold = 60
const itemA: EnrichedItem = {
  id: 100,
  name: '金素材A',
  type: 'skillLvUp',
  uses: 'ascension',
  detail: '',
  icon: '',
  background: 'gold',
  priority: 201,
  dropPriority: 0,
  largeCategory: '強化素材',
  category: '金素材',
}
// silver, largeCategory 強化素材(normal group) → DEFAULT_STOCK_BUFFER.normal.silver = 150
const itemB: EnrichedItem = {
  id: 200,
  name: '銀素材B',
  type: 'skillLvUp',
  uses: 'ascension',
  detail: '',
  icon: '',
  background: 'silver',
  priority: 202,
  dropPriority: 0,
  largeCategory: '強化素材',
  category: '銀素材',
}
const items = [itemA, itemB]

// toApiItemId(itemA, items) === '20' (generic gold intercept 2, index 0)
// toApiItemId(itemB, items) === '10' (generic silver intercept 1, index 0)

const quests: Quest[] = [
  { id: '1A01', section: '1章', area: 'エリアA', name: 'クエスト1', ap: 10 },
  { id: '1A02', section: '1章', area: 'エリアA', name: 'クエスト2', ap: 10 },
  { id: '1B01', section: '1章', area: 'エリアB', name: 'クエスト3', ap: 10 },
]
const allQuestIds = quests.map((q) => q.id)

const setLocalStorage = (key: string, value: unknown) =>
  localStorage.setItem(key, JSON.stringify(value))

const submitAndReadUrl = async () => {
  const fetchMock = stubFetch()
  render(<Result items={items} quests={quests} />)
  await userEvent.click(await submitButton())
  await waitFor(() => expect(fetchMock).toHaveBeenCalled())
  return solveCallUrl(fetchMock)
}

beforeEach(() => {
  localStorage.clear()
  catalogMock.mockReset()
  catalogMock.mockReturnValue(new Promise(() => {}))
  search.query = ''
  push.mockClear()
  vi.mocked(saveProgressSnapshot).mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('goSolver — goal A/B transport (5.1)', () => {
  it('reserveは在庫基準までの単一目標を送る', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'reserve')
    seedNeed({ '100': 5, '200': 3 })
    setLocalStorage('posession', { '100': 0, '200': 3 })
    const url = await submitAndReadUrl()
    expect(url.searchParams.get('items')).toBe('20:60,10:147')
    expect(url.searchParams.has('itemsStock')).toBe(false)
  })

  it('reserveでは未入力の対象素材を0個として送らない', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'reserve')
    seedNeed({ '100': 5 })
    setLocalStorage('posession', {})
    const fetchMock = stubFetch()

    render(<Result items={items} quests={quests} />)
    expect(await submitButton()).toBeDisabled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reserveのカードは育成必要数と在庫基準の最大値を表示する', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'reserve')
    seedNeed({ '100': 100 })
    setLocalStorage('posession', { '100': 0 })

    render(<Result items={items} quests={quests} />)
    expect(
      await screen.findByText('(育成 100 / 在庫基準 60 の大きい方)'),
    ).toBeInTheDocument()
    expect(screen.queryByText('+ストック 60')).toBeNull()
  })

  it('reserveでは未入力素材を不足として数えない', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'reserve')
    seedNeed({ '100': 5, '200': 3 })
    setLocalStorage('posession', { '200': 3 })

    render(<Result items={items} quests={quests} />)
    expect(screen.getByText('金素材A')).toBeInTheDocument()
    expect(screen.queryByText('−5')).toBeNull()
    expect(screen.getByText('−147')).toBeInTheDocument()
  })

  it('reserveの不足フィルタは有限目標の不足を使う', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'reserve')
    seedNeed({ '200': 3 })
    setLocalStorage('posession', { '200': 3 })

    render(<Result items={items} quests={quests} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '不足' }))
    expect(screen.getByText('銀素材B')).toBeInTheDocument()
  })

  it('stockEnabled OFF: sends items only, no itemsStock', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5, '200': 3 })
    setLocalStorage('posession', { '100': 0, '200': 3 })
    const url = await submitAndReadUrl()
    expect(url.searchParams.get('items')).toBe('20:5')
    expect(url.searchParams.has('itemsStock')).toBe(false)
  })
})

describe('goSolver — ストック込みの印', () => {
  it('reserveで送った要求には stockIncluded=true が付く', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'reserve')
    seedNeed({ '100': 5, '200': 3 })
    setLocalStorage('posession', { '100': 0, '200': 3 })
    const url = await submitAndReadUrl()
    expect(url.searchParams.get('stockIncluded')).toBe('true')
  })

  it('trainingで送った要求には stockIncluded が付かない', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'training')
    seedNeed({ '100': 5, '200': 3 })
    setLocalStorage('posession', { '100': 0, '200': 3 })
    const url = await submitAndReadUrl()
    expect(url.searchParams.get('items')).toBe('20:5')
    expect(url.searchParams.has('stockIncluded')).toBe(false)
  })
})

describe('goSolver — quest exclusion (5.2)', () => {
  it('sends only the checked (non-excluded) quest ids, as full ids not prefixes', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', {})
    setLocalStorage('excludedQuests', ['1A02'])
    const fetchMock = stubFetch()

    render(<Result items={items} quests={quests} />)
    await userEvent.click(await submitButton())

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const url = solveCallUrl(fetchMock)
    expect(url.searchParams.get('quests')).toBe('1A01,1B01')
  })
})

describe('goSolver — boundary cases (5.3)', () => {
  it('(a) reserve目標だけ不足する場合も単一itemsで送る', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'reserve')
    seedNeed({ '200': 3 })
    setLocalStorage('posession', { '200': 3 })
    const fetchMock = stubFetch()

    render(<Result items={items} quests={quests} />)
    const button = await submitButton()
    expect(button).not.toBeDisabled()
    await userEvent.click(button)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const url = solveCallUrl(fetchMock)
    expect(url.searchParams.get('items')).toBe('10:147')
    expect(url.searchParams.has('itemsStock')).toBe(false)
  })

  it('(b) goal A=0 and goal B=0: submission is blocked, fetch is not called, validation message is shown', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({})
    setLocalStorage('posession', {})
    const fetchMock = stubFetch()

    render(<Result items={items} quests={quests} />)
    const button = await submitButton()
    expect(button).toBeDisabled()
    await userEvent.click(button)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      screen.getByText('集めたいアイテムの数を最低1つ入力してください。'),
    ).toBeInTheDocument()
  })

  it('(c) zero quests selected: submission is blocked and fetch is not called', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', {})
    setLocalStorage('excludedQuests', allQuestIds)
    const fetchMock = stubFetch()

    render(<Result items={items} quests={quests} />)
    const button = await submitButton()
    expect(button).toBeDisabled()
    await userEvent.click(button)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      screen.getByText('周回対象に含めるクエストを最低1つ選択してください。'),
    ).toBeInTheDocument()
  })
})

describe('result sections', () => {
  it('アドバイザーは開いた状態で #advisor に結び付く', () => {
    render(<Result items={items} quests={quests} />)
    expect(document.getElementById('advisor')).toBeTruthy()
    expect(screen.getByText('advisor')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '配布・交換券アドバイザー' }),
    ).toHaveAttribute('aria-expanded', 'true')
  })

  it('クエスト選択は閉じて始まり、ヘッダーで開く', async () => {
    const user = userEvent.setup()
    render(<Result items={items} quests={quests} />)
    expect(screen.queryByText('1章')).not.toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: '周回対象に含めるクエスト' }),
    )
    expect(screen.getByText('1章')).toBeInTheDocument()
  })
})

describe('goSolver — recovers from a failed submission', () => {
  it('clears the loading state after fetch rejects, so the user can retry', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down'))
    vi.stubGlobal('fetch', fetchMock)

    render(<Result items={items} quests={quests} />)
    const button = await submitButton()
    await userEvent.click(button)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    // Without the fix, the button stays disabled forever (isLoading never
    // resets) and the user cannot retry without reloading the page.
    await waitFor(() => expect(button).not.toBeDisabled())

    errorSpy.mockRestore()
  })
})

describe('goSolver — result visibility', () => {
  beforeEach(() => {
    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
  })

  it('submits isPublic=true when unauthenticated even if defaultPublic=false is in localStorage', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', {})
    localStorage.setItem('farming/defaultPublic', 'false')

    const url = await submitAndReadUrl()
    expect(url.searchParams.get('isPublic')).toBe('true')
  })

  it('submits isPublic=false when authenticated and defaultPublic=false is in localStorage', async () => {
    mockSession.mockReturnValue({
      data: { user: { id: 'user-1' } },
      status: 'authenticated',
    })
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', {})
    localStorage.setItem('farming/defaultPublic', 'false')

    const url = await submitAndReadUrl()
    expect(url.searchParams.get('isPublic')).toBe('false')
  })

  it('disables solve button while session status is loading', async () => {
    mockSession.mockReturnValue({ data: null, status: 'loading' })
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', {})

    render(<Result items={items} quests={quests} />)
    const button = await submitButton()
    expect(button).toBeDisabled()
  })
})

describe('goSolver — progress snapshot', () => {
  const solveSuccessfully = async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', {})
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'solve-1', isPublic: true }),
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<Result items={items} quests={quests} />)
    await userEvent.click(await submitButton())
    await waitFor(() => expect(push).toHaveBeenCalledWith('/farming/results/solve-1'))
  }

  it('does not save a snapshot when unauthenticated', async () => {
    mockSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    await solveSuccessfully()
    expect(saveProgressSnapshot).not.toHaveBeenCalled()
  })

  it('saves a snapshot when authenticated', async () => {
    mockSession.mockReturnValue({
      data: { user: { id: 'user-1' } },
      status: 'authenticated',
    })
    await solveSuccessfully()
    expect(saveProgressSnapshot).toHaveBeenCalledTimes(1)
  })
})

describe('所持数の保存 — 未入力を0個として書かない (#263)', () => {
  // jsdom は scrollIntoView を持たない（MatCard が編集開始時に呼ぶ）。
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })
  const stored = () => localStorage.getItem('posession')
  const storedCounts = () => JSON.parse(stored() ?? 'null') as unknown
  const one = (root: ParentNode, selector: string) => {
    const el = root.querySelector<HTMLElement>(selector)
    if (!el) throw new Error(`not found: ${selector}`)
    return el
  }
  const ownedCell = (root: ParentNode = document) =>
    one(root, '.c-mat-count-val.owned')
  const blurWith = async (value: string | null) => {
    const user = userEvent.setup()
    await user.click(ownedCell())
    const input = one(document, '.c-mat-count-input')
    if (value !== null) {
      await user.clear(input)
      if (value !== '') await user.type(input, value)
    }
    await user.tab()
  }

  it('必要数をクエリで受け取って開いただけでは保存しない', async () => {
    search.query = '100=5&200=3'
    render(<Result items={items} quests={quests} />)
    await screen.findByText('金素材A')
    expect(stored()).toBeNull()
  })

  it('未入力の欄を触って離しても保存しない', async () => {
    seedNeed({ '100': 5 })
    render(<Result items={items} quests={quests} />)
    await screen.findByText('金素材A')
    expect(ownedCell()).toHaveTextContent('—')
    await blurWith(null)
    expect(stored()).toBeNull()
  })

  it('入力済みの欄を空欄にすると品目ごと消える', async () => {
    seedNeed({ '100': 5, '200': 3 })
    setLocalStorage('posession', { '100': 10, '200': 3 })
    render(<Result items={items} quests={quests} />)
    await screen.findByText('10')
    await blurWith('')
    await waitFor(() => expect(storedCounts()).toEqual({ '200': 3 }))
  })

  it('0 と入力すれば 0 個として保存する', async () => {
    seedNeed({ '100': 5 })
    render(<Result items={items} quests={quests} />)
    await screen.findByText('金素材A')
    await blurWith('0')
    await waitFor(() => expect(storedCounts()).toEqual({ '100': 0 }))
  })

  it('reserveで空欄にした素材は、その場で不足の対象から外れる', async () => {
    setLocalStorage('efficiency/farmingPurpose', 'reserve')
    seedNeed({ '100': 5 })
    setLocalStorage('posession', { '100': 0 })
    render(<Result items={items} quests={quests} />)
    expect(await screen.findByText('−60')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(ownedCell())
    await user.clear(one(document, '.c-mat-count-input'))
    await user.tab()
    await waitFor(() => expect(screen.queryByText('−60')).toBeNull())
  })
})

describe('必要数（育成ぶん + クラススコアぶん）', () => {
  // セイバーピース。ascension(3xx)・silver の先頭なので API ID は 60。
  const piece: EnrichedItem = {
    id: 7001,
    name: 'セイバーピース',
    type: 'tdLvUp',
    uses: 'ascension',
    detail: '',
    icon: '',
    background: 'silver',
    priority: 301,
    dropPriority: 0,
    largeCategory: 'モニュピ',
    category: 'ピース',
  }
  const withPiece = [...items, piece]
  const saberTarget = {
    classes: {
      saber: 'target', archer: 'none', lancer: 'none', rider: 'none', caster: 'none',
      assassin: 'none', berserker: 'none', extra1: 'none', extra2: 'none',
    },
  }
  const requiredOf = (name: string) => {
    const card = screen.getByText(name).closest('.c-mat-card')
    if (!card) throw new Error(`no card for ${name}`)
    return card.querySelector('.c-mat-count-val.required')?.textContent
  }
  const deferredCatalog = () => {
    let resolve!: (v: MaterialCatalogV1) => void
    catalogMock.mockReturnValue(new Promise<MaterialCatalogV1>((r) => { resolve = r }))
    return (materials: MaterialsForServants) => resolve(catalogOf(materials))
  }
  const readServantResult = () => JSON.parse(localStorage.getItem('material/servant-result') ?? 'null') as unknown

  it('クラススコアの目標を増やしたあとでも、内訳のクラススコアぶんは全体を上回らない', async () => {
    seedNeed({ '7001': 10 })
    setLocalStorage('classScore', saberTarget)
    render(<Result items={withPiece} quests={quests} />)
    await waitFor(() => expect(requiredOf('セイバーピース')).toBe('150'))
    expect(screen.getByText('(内CS: 140)')).toBeInTheDocument()
  })

  it('移行前の端末でクエリなしに開くと、取得中は旧値を表示し、取得後に移行して合算の値に切り替わる', async () => {
    const { state, materials } = servantNeedOf({ '7001': 10 })
    setLocalStorage('material', state)
    setLocalStorage('material/result', { '7001': 100 })
    setLocalStorage('classScore', saberTarget)
    const resolve = deferredCatalog()
    render(<Result items={withPiece} quests={quests} />)

    await waitFor(() => expect(requiredOf('セイバーピース')).toBe('100'))
    // 旧値は合算済みなので、クラススコアぶんの内訳を出さない（足しもしない）
    expect(screen.queryByText(/内CS/)).toBeNull()
    expect(localStorage.getItem('material/servant-result')).toBeNull()

    resolve(materials)
    await waitFor(() => expect(requiredOf('セイバーピース')).toBe('150'))
    expect(screen.getByText('(内CS: 140)')).toBeInTheDocument()
    expect(readServantResult()).toEqual({ '7001': 10, '1': 0 })
  })

  it('取得に失敗したら旧値のまま表示し、古い可能性を出す', async () => {
    const { state } = servantNeedOf({ '7001': 10 })
    setLocalStorage('material', state)
    setLocalStorage('material/result', { '7001': 100 })
    catalogMock.mockRejectedValue(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Result items={withPiece} quests={quests} />)
    expect(await screen.findByText(/必要数が古い可能性があります/)).toBeInTheDocument()
    expect(requiredOf('セイバーピース')).toBe('100')
  })

  it('移行前の端末でクエリ付きに開くと、取得中はクエリの値を使い、求めた育成ぶんが空でなければそれに切り替える', async () => {
    search.query = '100=7'
    const { state, materials } = servantNeedOf({ '100': 5 })
    setLocalStorage('material', state)
    setLocalStorage('material/result', { '100': 99 })
    const resolve = deferredCatalog()
    render(<Result items={items} quests={quests} />)

    await waitFor(() => expect(requiredOf('金素材A')).toBe('7'))
    resolve(materials)
    await waitFor(() => expect(requiredOf('金素材A')).toBe('5'))
    // クエリの値は保存しない
    expect(readServantResult()).toEqual({ '100': 5, '1': 0 })
  })

  it('移行後の端末でクエリ付きに開くと、求めた育成ぶんが空ならクエリの値を育成ぶんとして使い、保存しない', async () => {
    search.query = '7001=7'
    setLocalStorage('material', createChaldeaState(['1']))
    setLocalStorage('material/servant-result', {})
    setLocalStorage('classScore', saberTarget)
    render(<Result items={withPiece} quests={quests} />)

    await waitFor(() => expect(requiredOf('セイバーピース')).toBe('147'))
    expect(screen.getByText('(内CS: 140)')).toBeInTheDocument()
    expect(readServantResult()).toEqual({})
    expect(catalogMock).not.toHaveBeenCalled()
  })

  it('移行後の端末でクエリ付きに開いても、求めた育成ぶんが空でなければそれを使う', async () => {
    search.query = '100=7'
    seedNeed({ '100': 5 })
    render(<Result items={items} quests={quests} />)
    await waitFor(() => expect(requiredOf('金素材A')).toBe('5'))
    expect(readServantResult()).toEqual({ '100': 5, '1': 0 })
  })

  it('ソルバー連携のパラメータにも、育成ぶんとクラススコアぶんを合算した値が渡る', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    setLocalStorage('efficiency/farmingPurpose', 'training')
    seedNeed({ '7001': 10 })
    setLocalStorage('material/result', { '7001': 999 })
    setLocalStorage('classScore', saberTarget)
    const fetchMock = stubFetch()
    render(<Result items={withPiece} quests={quests} />)
    await waitFor(() => expect(requiredOf('セイバーピース')).toBe('150'))
    await userEvent.click(await submitButton())
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(solveCallUrl(fetchMock).searchParams.get('items')).toBe('60:150')
  })
})

describe('goSolver — Storm Pod budget control', () => {
  it('allows selecting the 9-pod preset on /material/result, persists it, and forwards maxPods=9', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', { '100': 0 })
    const fetchMock = stubFetch()
    const user = userEvent.setup()

    render(<Result items={items} quests={quests} />)
    await user.click(await screen.findByRole('button', { name: '手持ち上限 (9)' }))
    expect(localStorage.getItem(STORAGE_KEYS.FARMING_MAX_PODS)).toBe('9')
    expect(screen.getByText('ポッド上限 9個')).toBeInTheDocument()

    await user.click(await submitButton())
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(solveCallUrl(fetchMock).searchParams.get('maxPods')).toBe('9')
  })

  it('allows setting a custom Storm Pod limit via numeric input and clearing back to unlimited', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', { '100': 0 })
    const fetchMock = stubFetch()
    const user = userEvent.setup()

    render(<Result items={items} quests={quests} />)
    const input = await screen.findByRole('spinbutton', {
      name: 'ストーム・ポッドの上限回数',
    })
    await user.type(input, '3')
    expect(localStorage.getItem(STORAGE_KEYS.FARMING_MAX_PODS)).toBe('3')

    await user.click(await submitButton())
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(solveCallUrl(fetchMock).searchParams.get('maxPods')).toBe('3')

    await user.click(screen.getByRole('button', { name: '制限なし' }))
    expect(localStorage.getItem(STORAGE_KEYS.FARMING_MAX_PODS)).toBe('null')

    fetchMock.mockClear()
    await user.click(await submitButton())
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(solveCallUrl(fetchMock).searchParams.has('maxPods')).toBe(false)
  })

  it('loads pre-existing stored farming/maxPods and forwards it to /api/solve', async () => {
    setLocalStorage('efficiency/stockEnabled', false)
    setLocalStorage(STORAGE_KEYS.FARMING_MAX_PODS, 0)
    seedNeed({ '100': 5 })
    setLocalStorage('posession', { '100': 0 })
    const fetchMock = stubFetch()

    render(<Result items={items} quests={quests} />)
    expect(await screen.findByText('ポッドなし')).toBeInTheDocument()

    await userEvent.click(await submitButton())
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(solveCallUrl(fetchMock).searchParams.get('maxPods')).toBe('0')
  })
})

describe('交換券で交換した数の反映', () => {
  it('素材と券を続けて更新しても両方が保存され、上の素材の所持数に出て、開き直しても残る', async () => {
    seedNeed({ '100': 30 })
    setLocalStorage(STORAGE_KEYS.POSSESSION, { '100': 12, '200': 5, '10115': 8 })
    const view = render(<Result items={items} quests={quests} />)
    await userEvent.click(await screen.findByRole('button', { name: 'advisor' }))
    const owned = () => screen.getByText('金素材A').closest('.c-mat-card')?.querySelector('.c-mat-count-val.owned')
    await waitFor(() => expect(owned()).toHaveTextContent('16'))
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.POSSESSION) ?? '{}')).toEqual({ '100': 16, '200': 5, '10115': 4 }),
    )
    view.unmount()
    render(<Result items={items} quests={quests} />)
    await waitFor(() => expect(owned()).toHaveTextContent('16'))
  })
})
