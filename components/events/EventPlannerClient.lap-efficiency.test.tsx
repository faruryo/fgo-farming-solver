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

// 1箱 250 通貨・中身は素材 g が 100 個。1周 AP40 で通貨 10 個と g が 2 個 → 1周で箱の 1/25 ぶん。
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

  it('通常ドロップに、1周の通貨で開けられる箱の中身を足して採点する', () => {
    render(<EventPlannerClient event={event} />)

    // 1周あたり g = 2 + 100 × (10 ÷ 250) = 6 → 6/40 ÷ 0.3 = 0.5、重み 2 で 1.00。
    // 箱の分を足し忘れると 2/40 ÷ 0.3 × 2 = 0.33。
    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(within(boxRow()).getByText('40 AP')).toBeInTheDocument()
  })

  it('周回クエストごとに、そのクエストの1周の通貨で採点して点の高い順に並べ、推奨レベルを添える', () => {
    const [node] = event.farmingNodes
    const second = { ...node, questId: 2, name: '超級', recommendLv: '90++', drops: [{ itemId: 94001, perRun: 25 }, { itemId: 6501, perRun: 2 }] }
    render(<EventPlannerClient event={{ ...event, farmingNodes: [node, second] }} />)

    // 超級は 1周で箱の 25/250 → g = 2 + 10 = 12 → 2.00。上級は 1.00 のまま。
    expect(within(section()).getAllByText(/^(上級|超級)$/).map(e => e.textContent)).toEqual(['超級', '上級'])
    expect(within(boxRow('超級')).getByText('2.00')).toBeInTheDocument()
    expect(within(boxRow('超級')).getByText('Lv 90++')).toBeInTheDocument()
    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(within(boxRow()).queryByText(/^Lv /)).not.toBeInTheDocument()
  })

  it('手持ちの通貨と開封済みの箱数は、点に影響しない', () => {
    const limited = { ...event, lotteries: [0, 1, 2].map(boxIndex => ({ ...event.lotteries[0], boxIndex })) }
    localStorage.setItem('events/boxPlan', JSON.stringify({ [event.id]: { ownedCurrency: 700, openedBoxes: 2 } }))
    render(<EventPlannerClient event={limited} />)

    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
  })
})

// 交換所の通貨（94002）は1周 40 個、素材 g は 1 個 10 通貨 → 1周で g 4 個ぶん。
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

  it('回数を選んだ品目のうち1周の通貨で買える分を足し、注記も交換所を含むものにする', () => {
    saveShopInputs()
    render(<EventPlannerClient event={shopEvent} />)

    // g = 2 + 4（箱）+ 4（交換所）= 10 → 10/40 ÷ 0.3 × 2 = 1.67。
    expect(within(boxRow()).getByText('1.67')).toBeInTheDocument()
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
    expect(within(boxRow()).getByText('1.67')).toBeInTheDocument()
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
    // 箱の中身 101 個 → 交換所なし 6.04/6 = 1.0067、g 1 個 1000 通貨の品目（1周で 0.04 個）を足して 6.08/6 = 1.0133。どちらも 1.01。
    const [lottery] = shopEvent.lotteries
    const fine = {
      ...shopEvent,
      shop: shopEvent.shop.map(item => ({ ...item, costAmount: 1000 })),
      lotteries: [{ ...lottery, contents: [{ itemId: 6501, num: 101, name: '金素材' }] }],
    }
    localStorage.setItem(
      eventShopInputsKey(event.id),
      JSON.stringify({ counts: countsToItemKeys(fine.shop, new Map([[0, 1]])), owned: {} }),
    )
    render(<EventPlannerClient event={fine} />)

    expect(within(boxRow()).getByText('1.01')).toBeInTheDocument()
    expect(screen.queryByText(/買い切った後/)).not.toBeInTheDocument()
  })

  it('1周で買い切れるときは、足すのは残りの個数まで（選んだ回数を超えない）', () => {
    // 1周 40 通貨・1個 10 通貨。残り 1 個（手持ち 490 で 49 個ぶん払える）なら足すのは 1 個で、7/6 = 1.17。
    saveShopInputs({ 94002: 490 })
    const { unmount } = render(<EventPlannerClient event={shopEvent} />)
    expect(within(boxRow()).getByText('1.17')).toBeInTheDocument()
    unmount()

    // 回数 1 だけ選んだときも同じ。
    localStorage.setItem(
      eventShopInputsKey(event.id),
      JSON.stringify({ counts: countsToItemKeys(shopEvent.shop, new Map([[0, 1]])), owned: {} }),
    )
    render(<EventPlannerClient event={shopEvent} />)
    expect(within(boxRow()).getByText('1.17')).toBeInTheDocument()
  })

  it('手持ちの交換所の通貨で全部払えるときは足さない', () => {
    saveShopInputs({ 94002: 500 })
    render(<EventPlannerClient event={shopEvent} />)

    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(screen.queryByText(/買い切った後/)).not.toBeInTheDocument()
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
    expect(within(section()).getByText('通常ドロップ＋1周で集まる通貨で開けられる箱の中身')).toBeInTheDocument()
  })
})

// 11 種類の箱。1〜10 箱目は素材 g が 200 個、くり返す 11 箱目は 100 個。
const loopEvent: EventPlannerEvent = {
  ...shopEvent,
  unlimitedBoxes: true,
  lotteries: Array.from({ length: 11 }, (_, boxIndex) => ({
    ...event.lotteries[0],
    boxIndex,
    contents: [{ itemId: 6501, num: boxIndex < 10 ? 200 : 100, name: '金素材' }],
  })),
}

const renderWithTarget = (targetBoxes: number) => {
  localStorage.setItem('events/boxPlan', JSON.stringify({ [event.id]: { targetBoxes } }))
  render(<EventPlannerClient event={loopEvent} />)
}

describe('箱計画の周回の効率を数える箱', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('items', JSON.stringify({ g: '1000' }))
    saveShopInputs()
  })
  afterEach(() => localStorage.clear())

  it.each([11, 12, 40])('最終箱のくり返し（目標 %s 箱）では、箱の分も交換所の分も目標箱数で変わらない', (targetBoxes) => {
    renderWithTarget(targetBoxes)

    expect(within(boxRow()).getByText('1.67')).toBeInTheDocument()
    expect(within(boxRow()).getByText('交換所を買い切った後 1.00')).toBeInTheDocument()
    expect(within(section()).getByText('箱の中身は11箱目以降で計算')).toBeInTheDocument()
  })

  it('目標が箱種類数より少なければ、目標の最後の1箱で数えて何箱目かを出す', () => {
    renderWithTarget(3)

    // g = 2 + 200 × (10 ÷ 250) + 4 = 14 → 2.33。
    expect(within(boxRow()).getByText('2.33')).toBeInTheDocument()
    expect(within(section()).getByText('箱の中身は3箱目で計算')).toBeInTheDocument()
  })

  it('目標が 0 箱なら箱の分を足さず、何箱目かも出さない', () => {
    renderWithTarget(0)

    // g = 2 + 4（交換所）= 6 → 1.00。
    expect(within(boxRow()).getByText('1.00')).toBeInTheDocument()
    expect(within(section()).queryByText(/箱目/)).not.toBeInTheDocument()
  })
})
