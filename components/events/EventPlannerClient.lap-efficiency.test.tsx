// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { EventPlannerClient } from './EventPlannerClient'
import type { EventPlannerEvent } from '../../lib/master-data/types'
import { countsToItemKeys } from '../../lib/event-shop-summary'
import { eventShopInputsKey } from '../../lib/constants/storage-keys'

vi.mock('react-i18next', async () => (await import('./events-i18n-test-utils')).eventsTranslationMock())

// 素材 g(6501) の最良は 12個/40AP = 0.3/AP のクエスト 1 つだけ。
vi.mock('../../hooks/use-drops', () => ({
  useDrops: () => ({
    items: [{ id: 'g', name: '金素材', category: '金素材', largeCategory: '強化素材', shortName: 'g', atlasId: 6501 }],
    quests: [{ id: 'q1', area: '1章', name: 'ワン', section: 'x', ap: 40 }],
    drop_rates: [{ quest_id: 'q1', item_id: 'g', drop_rate: 12 }],
    campaigns: [],
    isLoading: false,
  }),
}))

// 1箱 250 通貨・中身は素材 g が 100 個。1周 AP40 で通貨 10 個と g が 2 個 → 25 周。
const event: EventPlannerEvent = {
  id: 80002,
  name: 'テストイベント',
  type: 'eventQuest',
  startedAt: 1000,
  endedAt: 2000,
  currency: { id: 94001, name: '武蔵うどん', icon: '' },
  unlimitedBoxes: false,
  lotteries: [{ boxIndex: 0, costPerBox: 250, contents: [{ itemId: 6501, num: 100, name: '金素材' }], rareRewards: [] }],
  shop: [],
  farmingNodes: [{ questId: 1, name: '上級', ap: 40, drops: [{ itemId: 94001, perRun: 10 }, { itemId: 6501, perRun: 2 }] }],
}

describe('箱計画の周回の効率（画面のつなぎ込み）', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('items', JSON.stringify({ g: '1000' }))
  })
  afterEach(() => localStorage.clear())

  it('通常ドロップに、箱の中身を周回数で割った分を足して採点する', () => {
    render(<EventPlannerClient event={event} />)

    // 1周あたり g = 2 + 100 ÷ 25 = 6 → 6/40 ÷ 0.3 = 0.5、重み 2 で 1.00。
    // 箱の分を足し忘れると 2/40 ÷ 0.3 × 2 = 0.33、周回数を取り違えると別の値になる。
    const row = screen.getByText('箱の周回（1周）').closest('.u-fgo-card') as HTMLElement
    expect(within(row).getByText('1.00')).toBeInTheDocument()
  })

  it('手持ちの通貨で払える箱の分は、周回の成果に数えない', () => {
    localStorage.setItem('events/boxPlan', JSON.stringify({ [event.id]: { ownedCurrency: 200 } }))
    render(<EventPlannerClient event={event} />)

    // 残り 50 通貨を 5 周で集める。箱の中身 100 個のうち周回で払う 50/250 ぶんの 20 個を 5 周で割って 4 → 2 + 4 = 6 → 1.00。
    // 割合を掛け忘れると 2 + 100 ÷ 5 = 22 → 3.67 になる。
    const row = screen.getByText('箱の周回（1周）').closest('.u-fgo-card') as HTMLElement
    expect(within(row).getByText('1.00')).toBeInTheDocument()
  })
})

// 交換所の通貨（94002）は1周 40 個 → 25 周で 1000 個。素材 g は 1 個 10 通貨。
const shopEvent: EventPlannerEvent = {
  ...event,
  shop: [{ itemId: 6501, qty: 1, costItemId: 94002, costAmount: 10, limitNum: 100 }],
  farmingNodes: event.farmingNodes.map(node => ({ ...node, drops: [...node.drops, { itemId: 94002, perRun: 40 }] })),
}

const saveShopInputs = (owned: Record<string, number> = {}) =>
  localStorage.setItem(
    eventShopInputsKey(event.id),
    JSON.stringify({ counts: countsToItemKeys(shopEvent.shop, new Map([[0, 50]])), owned }),
  )

const boxRow = () => screen.getByText('箱の周回（1周）').closest('.u-fgo-card') as HTMLElement

describe('箱計画の周回の効率に足す交換所の分（画面のつなぎ込み）', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('items', JSON.stringify({ g: '1000' }))
  })
  afterEach(() => localStorage.clear())

  it('回数を選んだ品目を周回数で割って足し、注記も交換所を含むものにする', () => {
    saveShopInputs()
    render(<EventPlannerClient event={shopEvent} />)

    // g = 2 + 100 ÷ 25 + 50 ÷ 25 = 8 → 8/40 ÷ 0.3 × 2 = 1.33。
    expect(within(boxRow()).getByText('1.33')).toBeInTheDocument()
    expect(within(boxRow()).getByText(/交換所で回数を選んだ品目/)).toBeInTheDocument()
  })

  it('回数を選んでいなければ点は変わらず、交換所タブで保存されると読み直す', () => {
    render(<EventPlannerClient event={shopEvent} />)
    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()

    // 交換所タブの useLocalStorage が書いた後に出すのと同じ通知。
    act(() => {
      saveShopInputs()
      window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: eventShopInputsKey(event.id) } }))
    })
    expect(within(boxRow()).getByText('1.33')).toBeInTheDocument()
  })

  it('手持ちの交換所の通貨で払える分は数えない', () => {
    saveShopInputs({ 94002: 400 })
    render(<EventPlannerClient event={shopEvent} />)

    // 対価 500 のうち周回で払う 100 ぶんの 10 個だけ → g = 6.4 → 1.07。
    expect(within(boxRow()).getByText('1.07')).toBeInTheDocument()
  })

  it('「いらない」の品目は足さない', () => {
    saveShopInputs()
    localStorage.setItem('events/shopWantedItems', JSON.stringify({ 6501: false }))
    render(<EventPlannerClient event={shopEvent} />)

    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
  })

  it('対価が箱の通貨の品目は、箱に使う通貨なので足さない', () => {
    const boxPriced = { ...shopEvent, shop: shopEvent.shop.map(item => ({ ...item, costItemId: 94001 })) }
    // 保存値のキーは対価の通貨を含むので、この交換所のキーで保存する。
    localStorage.setItem(
      eventShopInputsKey(event.id),
      JSON.stringify({ counts: countsToItemKeys(boxPriced.shop, new Map([[0, 50]])) }),
    )
    render(<EventPlannerClient event={boxPriced} />)

    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
  })

  it('交換所の無いイベントは、保存値があっても点と注記が変わらない', () => {
    saveShopInputs()
    render(<EventPlannerClient event={event} />)

    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(within(boxRow()).getByText('通常ドロップ＋箱の中身を周回数で割った分')).toBeInTheDocument()
  })
})
