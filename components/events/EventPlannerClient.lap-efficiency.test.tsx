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

// 「周回の効率」の節と、その中のクエストの行。クエスト名は計算結果の周回の内訳にも出るので、節の中で探す。
const section = () => screen.getByText('周回の効率').parentElement as HTMLElement
const boxRow = (name = '上級') => within(section()).getByText(name).closest('.u-fgo-card') as HTMLElement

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
    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(within(boxRow()).getByText('40 AP')).toBeInTheDocument()
  })

  it('周回クエストごとに、そのクエストの周回数で採点して点の高い順に並べ、推奨レベルを添える', () => {
    const [node] = event.farmingNodes
    const second = { ...node, questId: 2, name: '超級', recommendLv: '90++', drops: [{ itemId: 94001, perRun: 25 }, { itemId: 6501, perRun: 2 }] }
    render(<EventPlannerClient event={{ ...event, farmingNodes: [node, second] }} />)

    // 超級は 250 ÷ 25 = 10 周 → g = 2 + 100 ÷ 10 = 12 → 2.00。上級は 25 周のまま 1.00。
    expect(within(section()).getAllByText(/^(上級|超級)$/).map(e => e.textContent)).toEqual(['超級', '上級'])
    expect(within(boxRow('超級')).getByText('2.00')).toBeInTheDocument()
    expect(within(boxRow('超級')).getByText('Lv 90++')).toBeInTheDocument()
    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(within(boxRow()).queryByText(/^Lv /)).not.toBeInTheDocument()
  })

  it('手持ちの通貨で払える箱の分は、周回の成果に数えない', () => {
    localStorage.setItem('events/boxPlan', JSON.stringify({ [event.id]: { ownedCurrency: 200 } }))
    render(<EventPlannerClient event={event} />)

    // 残り 50 通貨を 5 周で集める。箱の中身 100 個のうち周回で払う 50/250 ぶんの 20 個を 5 周で割って 4 → 2 + 4 = 6 → 1.00。
    // 割合を掛け忘れると 2 + 100 ÷ 5 = 22 → 3.67 になる。
    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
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

// 箱計画の結果（必要周回数・消費AP）の表示。
const planStats = () => ['必要周回数', '消費AP'].map(label => screen.getByText(label).parentElement?.textContent)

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
    expect(within(section()).getByText(/交換所で回数を選んだ品目/)).toBeInTheDocument()
  })

  it('回数を選んでいなければ点は変わらず、交換所タブで保存されると読み直して「買い切った後」に元の点を出す', () => {
    render(<EventPlannerClient event={shopEvent} />)
    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(screen.queryByText(/買い切った後/)).not.toBeInTheDocument()
    const before = planStats()

    // 交換所タブの useLocalStorage が書いた後に出すのと同じ通知。
    act(() => {
      saveShopInputs()
      window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: eventShopInputsKey(event.id) } }))
    })
    expect(within(boxRow()).getByText('1.33')).toBeInTheDocument()
    expect(within(boxRow()).getByText('交換所を買い切った後 1.00')).toBeInTheDocument()
    expect(planStats()).toEqual(before)
  })

  it('「買い切った後」は、交換所の分が点に入った行にだけ出す', () => {
    saveShopInputs()
    // 超級は交換所の通貨を落とさないので、足す分が無い。
    const [node] = event.farmingNodes
    const second = { ...node, questId: 2, name: '超級' }
    render(<EventPlannerClient event={{ ...shopEvent, farmingNodes: [...shopEvent.farmingNodes, second] }} />)

    expect(within(boxRow()).getByText(/買い切った後/)).toBeInTheDocument()
    expect(within(boxRow('超級')).queryByText(/買い切った後/)).not.toBeInTheDocument()
  })

  it('点の付かない品目（QP など）だけを買う行には「買い切った後」を出さない', () => {
    // atlasId 1（QP）は採点の対象外なので、買えても点は変わらない。
    const qpShop = { ...shopEvent, shop: shopEvent.shop.map(item => ({ ...item, itemId: 1 })) }
    localStorage.setItem(
      eventShopInputsKey(event.id),
      JSON.stringify({ counts: countsToItemKeys(qpShop.shop, new Map([[0, 50]])), owned: {} }),
    )
    render(<EventPlannerClient event={qpShop} />)

    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(screen.queryByText(/買い切った後/)).not.toBeInTheDocument()
  })

  it('交換所の分を足しても表示（小数2桁）が同じ行には「買い切った後」を出さない', () => {
    // 箱の中身 101 個 → 交換所なし 6.04/6 = 1.0067、交換所 1 回分を足して 6.08/6 = 1.0133。どちらも 1.01。
    const [lottery] = shopEvent.lotteries
    const fine = { ...shopEvent, lotteries: [{ ...lottery, contents: [{ itemId: 6501, num: 101, name: '金素材' }] }] }
    localStorage.setItem(
      eventShopInputsKey(event.id),
      JSON.stringify({ counts: countsToItemKeys(shopEvent.shop, new Map([[0, 1]])), owned: {} }),
    )
    render(<EventPlannerClient event={fine} />)

    expect(within(boxRow()).getByText('1.01')).toBeInTheDocument()
    expect(screen.queryByText(/買い切った後/)).not.toBeInTheDocument()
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
    expect(within(section()).getByText('通常ドロップ＋箱の中身を周回数で割った分')).toBeInTheDocument()
  })
})
