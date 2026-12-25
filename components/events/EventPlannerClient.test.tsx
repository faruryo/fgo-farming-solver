// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EventPlannerClient, collectSelectableItems, readBoxPlan } from './EventPlannerClient'
import { EventPlanResultCard } from './EventPlanResultCard'
import type { EventPlannerEvent } from '../../lib/master-data/types'
import { calcBoxLayer, runEventSolver } from '../../lib/event-plan'
import { computeApBudget } from '../../lib/ap-budget'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import type { RosterNeed } from '../../hooks/use-roster-need'

vi.mock('react-i18next', async () => (await import('./events-i18n-test-utils')).eventsTranslationMock())

// 「周回の効率」の節が jsdom から /api/drops を取りに行かないようにする（この節は別ファイルでテストする）。
vi.mock('../../hooks/use-drops', () => ({
  useDrops: () => ({ items: [], quests: [], drop_rates: [], campaigns: [], isLoading: false }),
}))

const rosterMock = vi.hoisted(() => ({
  // undefined のときは実フック（未設定の育成計画 → empty）を使う。
  value: undefined as RosterNeed | undefined,
}))

vi.mock('../../hooks/use-roster-need', async importOriginal => {
  const actual = await importOriginal<typeof import('../../hooks/use-roster-need')>()
  return { ...actual, useRosterNeed: () => rosterMock.value ?? actual.useRosterNeed() }
})

// 1箱 250 通貨、1周 AP40 で 10 個落ちる → 25 周・AP 1,000。
const boxEvent: EventPlannerEvent = {
  id: 80001,
  name: 'テストイベント',
  type: 'eventQuest',
  startedAt: 1000,
  endedAt: 2000,
  currency: { id: 94001, name: '武蔵うどん', icon: '' },
  unlimitedBoxes: false,
  lotteries: [{ boxIndex: 0, costPerBox: 250, contents: [], rareRewards: [] }],
  shop: [],
  farmingNodes: [{ questId: 1, name: '上級', ap: 40, drops: [{ itemId: 94001, perRun: 10 }] }],
}

describe('collectSelectableItems', () => {
  it('箱の内容だけを候補に出し、交換所の品目（アイテム・サーヴァント扱いとも）は出さない', () => {
    const items = collectSelectableItems({
      ...boxEvent,
      lotteries: [{ boxIndex: 0, costPerBox: 250, contents: [{ itemId: 6501, num: 5, name: '英雄の証' }], rareRewards: [] }],
      shop: [
        { itemId: 9305420, kind: 'svt', qty: 1, costItemId: 94001, costAmount: 50, limitNum: 2, name: '完璧なお正月' },
        { itemId: 9770500, kind: 'svt', qty: 1, costItemId: 94001, costAmount: 10, limitNum: 100, name: '叡智の大火' },
        { itemId: 9305420, qty: 1, costItemId: 94001, costAmount: 10, limitNum: 10, name: 'お正月のアイテム' },
      ],
    })
    expect(items).toEqual([{ id: 6501, name: '英雄の証', icon: undefined }])
  })
})

const breakdownOf = () => screen.getByText('AP予算内訳').closest('div.flex-col') as HTMLElement

const renderCard = (needCurrency: number) => {
  const boxLayer = calcBoxLayer(boxEvent, 1, 250 - needCurrency, 0)
  const solverResult = needCurrency > 0 ? runEventSolver(boxEvent, boxLayer.remainingCurrency, new Map()) : null
  const apBudget = computeApBudget(solverResult?.result.total_ap ?? 0, 144, 3)
  render(
    <EventPlanResultCard
      event={boxEvent}
      boxLayer={boxLayer}
      solverResult={solverResult}
      apBudget={apBudget}
      dropSource="atlas"
    />,
  )
}

describe('箱計画の AP 予算', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  it('内訳は交換所と同じく回復の回数・黄金の果実・必要聖晶石・課金額目安の4項目を出す #167', () => {
    renderCard(250)

    const breakdown = breakdownOf()
    expect(screen.getByText('最大AP 144 基準')).toBeInTheDocument()
    expect(within(breakdown).getByText('黄金の果実')).toBeInTheDocument()
    expect(within(breakdown).getByText('3')).toBeInTheDocument()
    expect(within(breakdown).getByText('所持 3')).toBeInTheDocument()
    expect(within(breakdown).getByText('必要聖晶石')).toBeInTheDocument()
    expect(within(breakdown).getByText('4')).toBeInTheDocument()
    expect(within(breakdown).getByText('課金額目安')).toBeInTheDocument()
    expect(within(breakdown).getByText('¥238')).toBeInTheDocument()
    expect(within(breakdown).getByText('回復の回数').nextElementSibling?.textContent).toBe('7')
    expect(breakdown.querySelector('.grid')?.children).toHaveLength(4)
  })

  it('箱から出る果実があると、その AP を内訳の先頭に出し、回復の回数から引く #353', async () => {
    localStorage.setItem('masterLevel', '157')
    const lotteries = [{ boxIndex: 0, costPerBox: 250, contents: [{ itemId: 104, num: 10, name: '青銅の果実' }], rareRewards: [] }]
    render(<EventPlannerClient event={{ ...boxEvent, lotteries }} />)
    await screen.findByText('最大AP 144')

    // 必要AP 1,000 − 青銅 40×10 = 600 → ⌈600/144⌉ = 5 回（引かなければ 7 回）。
    const grid = breakdownOf().querySelector('.grid')
    expect(grid?.children).toHaveLength(5)
    expect(grid?.firstElementChild?.textContent).toBe('箱から出る果実400 AP')
    expect(within(breakdownOf()).getByText('回復の回数').nextElementSibling?.textContent).toBe('5')
  })

  it('合計 AP が 0 のときは内訳が出ない', () => {
    renderCard(0)

    expect(screen.queryByText('AP予算内訳')).not.toBeInTheDocument()
    expect(screen.queryByText(/^最大AP .* 基準$/)).not.toBeInTheDocument()
  })

  it('箱計画の画面にマスターレベルと所持黄金の果実の入力欄があり、保存先の値で内訳を出す', async () => {
    localStorage.setItem('masterLevel', '157')
    localStorage.setItem('events/goldenFruit', '3')
    render(<EventPlannerClient event={boxEvent} />)

    expect(await screen.findByText('最大AP 144')).toBeInTheDocument()
    expect(screen.getByText('マスターレベル')).toBeInTheDocument()
    expect(screen.getByDisplayValue('157')).toBeInTheDocument()
    expect(screen.getByText('所持 黄金の果実')).toBeInTheDocument()
    expect(screen.getByDisplayValue('3')).toBeInTheDocument()

    expect(screen.getByText('最大AP 144 基準')).toBeInTheDocument()
    const breakdown = breakdownOf()
    expect(within(breakdown).getByText('所持 3')).toBeInTheDocument()
    expect(within(breakdown).getByText('¥238')).toBeInTheDocument()
    expect(within(breakdown).getByText('回復の回数')).toBeInTheDocument()
  })

  it('保存した所持数が壊れていても（null）落ちずに描画する', async () => {
    localStorage.setItem('masterLevel', '157')
    localStorage.setItem(STORAGE_KEYS.POSSESSION, 'null')
    render(<EventPlannerClient event={boxEvent} />)

    expect(await screen.findByText('最大AP 144')).toBeInTheDocument()
  })

  it('箱計画の画面で所持黄金の果実を変えると、内訳がその値に追いつく', async () => {
    localStorage.setItem('masterLevel', '157')
    localStorage.setItem('events/goldenFruit', '3')
    render(<EventPlannerClient event={boxEvent} />)
    await screen.findByText('最大AP 144')

    fireEvent.change(screen.getByDisplayValue('3'), { target: { value: '5' } })

    const breakdown = breakdownOf()
    expect(await within(breakdown).findByText('所持 5')).toBeInTheDocument()
    expect(within(breakdown).getByText('¥119')).toBeInTheDocument()
  })
})

// 1箱 300 通貨。箱の通貨を落とすクエストは1つ（素の 10.0・回数 5.0、AP40）。交換所の対価の通貨は別に2種。
const bonusEvent: EventPlannerEvent = {
  ...boxEvent,
  lotteries: [{ boxIndex: 0, costPerBox: 300, contents: [{ itemId: 6501, num: 5, name: '英雄の証' }], rareRewards: [] }],
  shop: [
    { itemId: 6502, qty: 1, costItemId: 94002, costAmount: 10, limitNum: 5, name: '虚影の塵', costName: '金の団子' },
    { itemId: 6503, qty: 1, costItemId: 94003, costAmount: 10, limitNum: 5, name: '竜の牙', costName: '銀の団子' },
  ],
  farmingNodes: [{ questId: 1, name: '上級', ap: 40, drops: [{ itemId: 94001, perRun: 10, countPerRun: 5 }] }],
}

const bonusLabel = (name: string) => `${name} のドロップボーナス`
const bonusInputOf = (name: string) => screen.queryByLabelText<HTMLInputElement>(bonusLabel(name))
const setBonus = (value: string) =>
  fireEvent.change(screen.getByLabelText(bonusLabel('武蔵うどん')), { target: { value } })

describe('箱計画のドロップ増加礼装のボーナス', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  it('箱を開ける通貨の初期値 0 の欄だけを、見出しと周回数と AP の説明とともに出す', () => {
    render(<EventPlannerClient event={bonusEvent} />)

    expect(screen.getByText('ドロップ増加礼装')).toBeInTheDocument()
    expect(
      screen.getByText('編成した礼装の 1ドロップにつき +N を入れると、周回数と AP がボーナス込みになります'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/1周の獲得量/)).not.toBeInTheDocument()
    expect(bonusInputOf('武蔵うどん')?.value).toBe('0')
    expect(bonusInputOf('金の団子')).toBeNull()
    expect(bonusInputOf('銀の団子')).toBeNull()
    expect(screen.getAllByLabelText(/のドロップボーナス$/)).toHaveLength(1)
  })

  it('ボーナスを入れると周回数と合計 AP がボーナス込みになり、注記が出る', () => {
    render(<EventPlannerClient event={bonusEvent} />)
    expect(screen.getByText('30 周 / 1,200 AP')).toBeInTheDocument()

    setBonus('2')

    expect(screen.getByText('15 周 / 600 AP')).toBeInTheDocument()
    expect(screen.getByText('入れたドロップ増加礼装のボーナス（1ドロップにつき +N）を足して計算しています。')).toBeInTheDocument()
  })

  it('すべてのボーナスが 0 のときは素の周回数と合計 AP のままで、注記が出ない', () => {
    render(<EventPlannerClient event={bonusEvent} />)
    setBonus('2')
    setBonus('0')

    expect(runEventSolver(bonusEvent, 300, new Map()).result.total_ap).toBe(1200)
    expect(screen.getByText('30 周 / 1,200 AP')).toBeInTheDocument()
    expect(screen.queryByText(/を足して計算しています/)).not.toBeInTheDocument()
  })

  it('入力モードを欲しいアイテムへ切り替えても、ボーナスの値と計算が保たれる', () => {
    render(<EventPlannerClient event={bonusEvent} />)
    setBonus('2')

    fireEvent.click(screen.getByText('欲しい素材で指定'))
    const row = screen
      .getAllByText('英雄の証')
      .map(el => el.closest('div.justify-between'))
      .find(el => el?.querySelector('input')) as HTMLElement
    fireEvent.change(within(row).getByRole('spinbutton'), { target: { value: '5' } })

    expect(bonusInputOf('武蔵うどん')?.value).toBe('2')
    expect(screen.getByText('15 周 / 600 AP')).toBeInTheDocument()
  })

  it('回数を持たないドロップだけのイベントでは、反映できない旨を出し、素の周回数のままにする', () => {
    const legacy: EventPlannerEvent = {
      ...bonusEvent,
      farmingNodes: [{ questId: 1, name: '上級', ap: 40, drops: [{ itemId: 94001, perRun: 10 }] }],
    }
    render(<EventPlannerClient event={legacy} />)
    setBonus('2')

    expect(screen.getByText('武蔵うどん はデータの更新前のため、ボーナスを反映できません。')).toBeInTheDocument()
    expect(screen.getByText('30 周 / 1,200 AP')).toBeInTheDocument()
  })

  it('ドロップの統計が無いイベントではボーナスの欄を出さない', () => {
    const noDrops: EventPlannerEvent = {
      ...bonusEvent,
      farmingNodes: [{ questId: 1, name: '上級', ap: 40, drops: [] }],
    }
    render(<EventPlannerClient event={noDrops} />)

    expect(screen.queryByText('ドロップ増加礼装')).not.toBeInTheDocument()
    expect(bonusInputOf('武蔵うどん')).toBeNull()
  })

  it('所持数とボーナスは端末に保存し、開き直しても残る。交換所の保存値は読まず書かない', () => {
    localStorage.setItem(`events/shopInputs/${bonusEvent.id}`, JSON.stringify({ counts: {}, owned: {}, bonus: { 94001: 3 } }))
    const ownedInput = () => screen.getByText('所持通貨').parentElement?.querySelector('input') as HTMLInputElement
    const shopInputs = () => Object.keys(localStorage).filter(key => key.startsWith('events/shopInputs/'))
    const savedBefore = localStorage.getItem(`events/shopInputs/${bonusEvent.id}`)
    const { unmount } = render(<EventPlannerClient event={bonusEvent} />)
    expect(bonusInputOf('武蔵うどん')?.value).toBe('0')
    setBonus('2')
    fireEvent.change(ownedInput(), { target: { value: '100' } })
    expect(ownedInput()).toHaveValue(100)
    expect(shopInputs()).toEqual([`events/shopInputs/${bonusEvent.id}`])
    expect(localStorage.getItem(`events/shopInputs/${bonusEvent.id}`)).toBe(savedBefore)
    unmount()

    render(<EventPlannerClient event={bonusEvent} />)
    expect(bonusInputOf('武蔵うどん')?.value).toBe('2')
    expect(ownedInput()).toHaveValue(100)
    expect(screen.getByText('入れたドロップ増加礼装のボーナス（1ドロップにつき +N）を足して計算しています。')).toBeInTheDocument()
  })

  it('-3 と 2.5 はそれぞれ 0 と 2 として扱う', () => {
    render(<EventPlannerClient event={bonusEvent} />)

    setBonus('-3')
    expect(bonusInputOf('武蔵うどん')?.value).toBe('0')
    expect(screen.getByText('30 周 / 1,200 AP')).toBeInTheDocument()

    setBonus('2.5')
    expect(bonusInputOf('武蔵うどん')?.value).toBe('2')
    expect(screen.getByText('15 周 / 600 AP')).toBeInTheDocument()
  })
})

describe('育成計画を読む前の入力モード', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    localStorage.clear()
    rosterMock.value = undefined
  })

  /** 入力モードの欄のボタン名・ボタンの見た目・未設定の説明の有無。 */
  const modeView = (status: 'unread' | 'empty') => {
    rosterMock.value = { status }
    const { unmount } = render(<EventPlannerClient event={boxEvent} />)
    const view = {
      buttons: ['育成ロスター連動', '箱数直接指定', '欲しい素材で指定'].map(name => screen.queryByRole('button', { name })),
      hasDescription: !!screen.queryByText(/サーヴァント一覧で育成ゴールを設定すると/),
    }
    const classNames = view.buttons.map(button => button?.className)
    unmount()
    return { present: view.buttons.map(button => !!button), classNames, hasDescription: view.hasDescription }
  }

  it('unread では育成計画のボタンを出さず、未設定の説明を empty と同じに出し、「箱数」で始まる', () => {
    const unread = modeView('unread')
    const empty = modeView('empty')

    expect(unread.present).toEqual([false, true, true])
    expect(unread.hasDescription).toBe(true)
    expect(unread).toEqual(empty)
    // 選ばれている「箱数」のボタンは、選ばれていない「欲しい素材」のボタンと見た目が違う。
    expect(unread.classNames[1]).not.toBe(unread.classNames[2])
  })
})

describe('箱計画の不足素材の所持数 #267', () => {
  // サーヴァント 1 の再臨 0→1 に素材 6001（Atlas ID）が 10 個要る。
  const ready: RosterNeed = {
    status: 'ready',
    chaldeaState: {
      '1': {
        disabled: false,
        targets: {
          ascension: { disabled: false, ranges: [{ start: 0, end: 1 }] },
          skill: { disabled: true, ranges: [{ start: 1, end: 1 }] },
          appendSkill: { disabled: true, ranges: [{ start: 0, end: 0 }] },
        },
      },
    },
    materialsForServants: {
      '1': {
        ascensionMaterials: { '0': { items: [{ item: { id: 6001 }, amount: 10 }], qp: 0 } },
        skillMaterials: {},
        appendSkillMaterials: {},
      },
    } as unknown as Extract<RosterNeed, { status: 'ready' }>['materialsForServants'],
    totalNeed: new Map([[6001, 10]]),
  }

  beforeEach(() => {
    localStorage.clear()
    rosterMock.value = ready
  })
  afterEach(() => {
    localStorage.clear()
    rosterMock.value = undefined
  })

  it('実所持数（posession）で足りている素材は不足に数えない', async () => {
    localStorage.setItem('masterLevel', '157')
    localStorage.setItem(STORAGE_KEYS.POSSESSION, JSON.stringify({ '6001': 10 }))
    render(<EventPlannerClient event={boxEvent} />)

    expect(await screen.findByText('最大AP 144')).toBeInTheDocument()
    expect(screen.queryByText('箱で埋まる不足素材（少ない箱で埋まる順）')).not.toBeInTheDocument()
  })

  it('実所持数が足りなければ不足に数え、周回目標（items）の値は所持数として読まない', async () => {
    localStorage.setItem(STORAGE_KEYS.POSSESSION, JSON.stringify({ '6001': 3 }))
    localStorage.setItem(STORAGE_KEYS.ITEMS, JSON.stringify({ '6001': '10' }))
    render(<EventPlannerClient event={boxEvent} />)

    expect(await screen.findByText('箱から出ない不足: 1種（フリクエで集める）')).toBeInTheDocument()
  })
})

describe('箱で埋まる不足素材の表 #349', () => {
  // 6501 は不足 10 で 1 箱 2 個（5 箱）、6502 は不足 4 で 1 箱 2 個（2 箱）、6503 は箱に無い。
  const tableEvent: EventPlannerEvent = {
    ...boxEvent,
    id: 80349,
    unlimitedBoxes: true,
    lotteries: [
      {
        boxIndex: 0,
        costPerBox: 250,
        contents: [{ itemId: 6501, num: 2, name: '英雄の証' }, { itemId: 6502, num: 2, name: '蛇の宝玉' }],
        rareRewards: [],
      },
    ],
  }
  const targetValue = () => (screen.getByText('目標箱数').nextElementSibling?.querySelector('input') as HTMLInputElement | null)?.value

  beforeEach(() => {
    localStorage.clear()
    rosterMock.value = {
      status: 'ready',
      chaldeaState: {},
      materialsForServants: {},
      totalNeed: new Map([[6501, 10], [6502, 4], [6503, 7]]),
    }
  })
  afterEach(() => {
    localStorage.clear()
    rosterMock.value = undefined
  })

  it('不足素材ごとに埋まる箱数の少ない順で出し、割合は出さず、箱から出ない不足は種類数だけ出す', () => {
    render(<EventPlannerClient event={tableEvent} />)

    const names = screen.getAllByRole('row').slice(1).map(row => within(row).getAllByRole('cell')[0]?.textContent)
    expect(names).toEqual(['蛇の宝玉', '英雄の証'])
    expect(screen.getByRole('button', { name: /蛇の宝玉.*2箱/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /英雄の証.*5箱/ })).toBeInTheDocument()
    expect(screen.getByText('箱から出ない不足: 1種（フリクエで集める）')).toBeInTheDocument()
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument()
  })

  it('行を選ぶとその箱数が目標箱数に入り、足りている行には「解消」が付く', () => {
    render(<EventPlannerClient event={tableEvent} />)

    fireEvent.click(screen.getByRole('button', { name: /英雄の証.*5箱/ }))

    expect(targetValue()).toBe('5')
    expect(screen.getAllByText(/解消/)).toHaveLength(2)
  })
})

describe('交換券で選べる素材のまとめ #350', () => {
  // 券は 1 箱 2 枚。不足は 6501 が 6、6502 が 4 で、合わせて 5 箱。
  const ticketEvent: EventPlannerEvent = {
    ...boxEvent,
    id: 80350,
    unlimitedBoxes: true,
    lotteries: [
      {
        boxIndex: 0,
        costPerBox: 250,
        contents: [{ itemId: 94000350, num: 2, name: '交換券' }],
        rareRewards: [],
        selectItems: [
          { itemId: 94000350, options: [{ itemId: 6501, num: 1, name: '英雄の証' }, { itemId: 6502, num: 1, name: '蛇の宝玉' }] },
        ],
      },
    ],
  }

  beforeEach(() => {
    localStorage.clear()
    rosterMock.value = { status: 'ready', chaldeaState: {}, materialsForServants: {}, totalNeed: new Map([[6501, 6], [6502, 4]]) }
  })
  afterEach(() => {
    localStorage.clear()
    rosterMock.value = undefined
  })

  it('券で選べる不足素材をまとめて出し、ボタンで目標箱数が入る', () => {
    render(<EventPlannerClient event={ticketEvent} />)

    const names = screen.getAllByRole('row').slice(1).map(row => within(row).getAllByRole('cell')[0]?.textContent)
    expect(names).toEqual(['交換券で選べる素材', '英雄の証', '蛇の宝玉'])

    fireEvent.click(screen.getByRole('button', { name: /交換券で選べる素材.*5箱/ }))

    const input = screen.getByText('目標箱数').nextElementSibling?.querySelector('input') as HTMLInputElement
    expect(input.value).toBe('5')
    expect(screen.getByText(/解消/)).toBeInTheDocument()
  })
})

describe('箱計画から交換所を外す', () => {
  // 交換所の対価は箱の通貨（武蔵うどん）と別の通貨。素材 6502 は箱の内容に無い。
  const shopEvent: EventPlannerEvent = {
    ...boxEvent,
    shop: [
      { itemId: 6502, qty: 1, costItemId: 94002, costAmount: 10, limitNum: 5, name: '虚影の塵', costName: '金の団子' },
    ],
  }

  beforeEach(() => {
    localStorage.clear()
    rosterMock.value = {
      status: 'ready',
      chaldeaState: {},
      materialsForServants: {},
      totalNeed: new Map([[6502, 20]]),
    }
  })
  afterEach(() => {
    localStorage.clear()
    rosterMock.value = undefined
  })

  it('育成ロスターで交換所の品目に不足があっても、交換所の行・在庫上限の警告を出さず、必要通貨は箱の分だけ', () => {
    render(<EventPlannerClient event={shopEvent} />)

    expect(screen.getByText('箱で埋まる不足素材（少ない箱で埋まる順）')).toBeInTheDocument()
    expect(screen.queryByText(/^交換所/)).not.toBeInTheDocument()
    expect(screen.queryByText('交換所の在庫上限に達したアイテムがあります')).not.toBeInTheDocument()
    expect(screen.getByText('250')).toBeInTheDocument()
  })

  it('欲しい素材指定の候補に交換所の品目は出ない', () => {
    render(<EventPlannerClient event={shopEvent} />)
    fireEvent.click(screen.getByText('欲しい素材で指定'))

    expect(screen.queryByText('虚影の塵')).not.toBeInTheDocument()
  })
})

describe('箱計画の不足（クラススコアと周回目的）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    localStorage.clear()
    rosterMock.value = undefined
  })

  it('育成対象のサーヴァントがいなくても、クラススコアの目標があれば「育成ロスター連動」が出る', async () => {
    localStorage.setItem(STORAGE_KEYS.CLASS_SCORE, JSON.stringify({ classes: { saber: 'target' } }))
    render(<EventPlannerClient event={boxEvent} />)

    expect(await screen.findByRole('button', { name: '育成ロスター連動' })).toBeInTheDocument()
    expect(screen.queryByText(/サーヴァント一覧で育成ゴールを設定すると/)).not.toBeInTheDocument()
  })

  it('周回目的を「新規サーヴァントに備える」に変えると、在庫基準の分が不足に加わり、表示もその目的になる', async () => {
    // 素材 6001（金素材）は必要数 10・所持 10 で、今の育成では足りている。金素材の在庫基準は既定で 60。
    rosterMock.value = { status: 'ready', chaldeaState: {}, materialsForServants: {}, totalNeed: new Map([[6001, 10]]) }
    localStorage.setItem(STORAGE_KEYS.POSSESSION, JSON.stringify({ '6001': 10 }))
    const items = [{ id: 6001, category: '金素材', largeCategory: '強化素材' }]
    render(<EventPlannerClient event={boxEvent} items={items} />)

    await waitFor(() => expect(screen.getByRole('button', { name: '今の育成を進める' })).toBeInTheDocument())
    expect(screen.queryByText('箱で埋まる不足素材（少ない箱で埋まる順）')).not.toBeInTheDocument()

    act(() => {
      localStorage.setItem(STORAGE_KEYS.FARMING_PURPOSE, JSON.stringify('reserve'))
      window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: STORAGE_KEYS.FARMING_PURPOSE } }))
    })

    expect(await screen.findByText('箱から出ない不足: 1種（フリクエで集める）')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '新規サーヴァントに備える' })).toBeInTheDocument()
    expect(screen.queryByText('不足は今の育成で計算')).not.toBeInTheDocument()
  })

  it('周回目的が「素材全体の効率を見る」のときは今の育成で求め、その旨を入力モードの欄に出す', async () => {
    rosterMock.value = { status: 'ready', chaldeaState: {}, materialsForServants: {}, totalNeed: new Map([[6001, 10]]) }
    localStorage.setItem(STORAGE_KEYS.POSSESSION, JSON.stringify({ '6001': 4 }))
    localStorage.setItem(STORAGE_KEYS.FARMING_PURPOSE, JSON.stringify('all'))
    const items = [{ id: 6001, category: '金素材', largeCategory: '強化素材' }]
    render(<EventPlannerClient event={boxEvent} items={items} />)

    expect(await screen.findByText('不足は今の育成で計算')).toBeInTheDocument()
    expect(screen.getByText('箱から出ない不足: 1種（フリクエで集める）')).toBeInTheDocument()
    expect(localStorage.getItem(STORAGE_KEYS.FARMING_PURPOSE)).toBe(JSON.stringify('all'))
  })
})

describe('箱計画の入力の保存', () => {
  const eventB: EventPlannerEvent = { ...bonusEvent, id: 80002 }
  const ownedInput = () => screen.getByText('所持通貨').parentElement?.querySelector('input') as HTMLInputElement
  const openedInput = () => screen.getByText('今開けた箱数').nextElementSibling?.querySelector('input') as HTMLInputElement
  const demandInput = () =>
    screen.getAllByText('英雄の証').map(el => el.closest('div.justify-between')?.querySelector('input')).find(Boolean) as HTMLInputElement
  const targetInput = () => screen.getByText('目標箱数').nextElementSibling?.querySelector('input') as HTMLInputElement
  const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.EVENTS_BOX_PLAN) ?? 'null') as unknown
  // 箱が 3 つあり、ドロップの統計が無い（手入力の欄が出る）イベント。
  const manualEvent: EventPlannerEvent = {
    ...boxEvent,
    id: 80003,
    lotteries: [0, 1, 2].map(boxIndex => ({ boxIndex, costPerBox: 250, contents: [{ itemId: 6501, num: 5, name: '英雄の証' }], rareRewards: [] })),
    farmingNodes: [{ questId: 1, name: '上級', ap: 40, drops: [] }],
  }

  beforeEach(() => localStorage.clear())
  afterEach(() => {
    localStorage.clear()
    rosterMock.value = undefined
    vi.restoreAllMocks()
  })

  it('モード・箱数・所持通貨・開けた箱数・ボーナス・手入力ドロップ・欲しい素材が、開き直しても残る', () => {
    const first = render(<EventPlannerClient event={manualEvent} />)
    fireEvent.change(targetInput(), { target: { value: '2' } })
    fireEvent.change(ownedInput(), { target: { value: '120' } })
    fireEvent.change(openedInput(), { target: { value: '1' } })
    fireEvent.change(screen.getByPlaceholderText('54.0'), { target: { value: '12.5' } })
    first.unmount()

    const second = render(<EventPlannerClient event={manualEvent} />)
    expect(targetInput()).toHaveValue(2)
    expect(ownedInput()).toHaveValue(120)
    expect(openedInput()).toHaveValue(1)
    expect(screen.getByPlaceholderText('54.0')).toHaveValue(12.5)
    fireEvent.click(screen.getByText('欲しい素材で指定'))
    fireEvent.change(demandInput(), { target: { value: '7' } })
    second.unmount()

    render(<EventPlannerClient event={manualEvent} />)
    expect(screen.getByText('欲しい素材の個数')).toBeInTheDocument()
    expect(demandInput()).toHaveValue(7)
    expect(ownedInput()).toHaveValue(120)
  })

  it('ボーナスは通貨の atlasId をキーにした object で保存し、開き直すと Map に戻って計算に効く', () => {
    const first = render(<EventPlannerClient event={bonusEvent} />)
    setBonus('2')
    expect(stored()).toEqual({ [bonusEvent.id]: { bonus: { 94001: 2 } } })
    first.unmount()

    render(<EventPlannerClient event={bonusEvent} />)
    expect(bonusInputOf('武蔵うどん')?.value).toBe('2')
    expect(screen.getByText('15 周 / 600 AP')).toBeInTheDocument()
  })

  it('イベントごとに別の値を持ち、片方の保存がもう片方を消さない', () => {
    const a = render(<EventPlannerClient event={bonusEvent} />)
    fireEvent.change(ownedInput(), { target: { value: '100' } })
    a.unmount()
    const b = render(<EventPlannerClient event={eventB} />)
    expect(ownedInput()).toHaveValue(0)
    fireEvent.change(ownedInput(), { target: { value: '300' } })
    b.unmount()

    render(<EventPlannerClient event={bonusEvent} />)
    expect(ownedInput()).toHaveValue(100)
    expect(stored()).toEqual({ [bonusEvent.id]: { ownedCurrency: 100 }, [eventB.id]: { ownedCurrency: 300 } })
  })

  it('保存済みの値があるイベントを開いても、読み込みで上書きされず、その値を出す（開いただけでは書かない）', () => {
    const saved = JSON.stringify({ [bonusEvent.id]: { mode: 'items', ownedCurrency: 80, openedBoxes: 2, bonus: { 94001: 1 } } })
    localStorage.setItem(STORAGE_KEYS.EVENTS_BOX_PLAN, saved)
    render(<EventPlannerClient event={bonusEvent} />)

    expect(screen.getByText('欲しい素材の個数')).toBeInTheDocument()
    expect(ownedInput()).toHaveValue(80)
    expect(openedInput()).toHaveValue(2)
    expect(bonusInputOf('武蔵うどん')?.value).toBe('1')
    expect(localStorage.getItem(STORAGE_KEYS.EVENTS_BOX_PLAN)).toBe(saved)
  })

  it('保存値が壊れている項目は今までの初期値に戻し、ほかの項目と不明な項目は影響しない', () => {
    localStorage.setItem(
      STORAGE_KEYS.EVENTS_BOX_PLAN,
      JSON.stringify({
        [manualEvent.id]: {
          mode: 'zzz',
          targetBoxes: -1,
          ownedCurrency: 'x',
          openedBoxes: null,
          manualDropPerRun: 5,
          itemDemandInput: { 6501: '-3', 6502: 'abc' },
          bonus: { 94001: -2 },
          unknown: 1,
        },
        [eventB.id]: { ownedCurrency: 40 },
      }),
    )
    render(<EventPlannerClient event={manualEvent} />)

    expect(screen.queryByText('欲しい素材の個数')).not.toBeInTheDocument()
    expect(targetInput()).toHaveValue(3)
    expect(ownedInput()).toHaveValue(0)
    expect(openedInput()).toHaveValue(0)
    expect(screen.getByPlaceholderText('54.0')).toHaveValue(null)
  })

  it.each(['null', '[]', '"x"', '{"80003":[]}'])('保存値全体が %s でも落ちず初期値で出す', raw => {
    localStorage.setItem(STORAGE_KEYS.EVENTS_BOX_PLAN, raw)
    render(<EventPlannerClient event={manualEvent} />)

    expect(targetInput()).toHaveValue(3)
    expect(ownedInput()).toHaveValue(0)
  })

  it('JSON として読めない保存値でも落ちず初期値で出す', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    localStorage.setItem(STORAGE_KEYS.EVENTS_BOX_PLAN, '{broken')
    render(<EventPlannerClient event={manualEvent} />)

    expect(ownedInput()).toHaveValue(0)
  })

  it('箱数の保存値が上限を超えていれば、箱数の上限に丸める', () => {
    localStorage.setItem(STORAGE_KEYS.EVENTS_BOX_PLAN, JSON.stringify({ [manualEvent.id]: { targetBoxes: 99 } }))
    render(<EventPlannerClient event={manualEvent} />)

    expect(targetInput()).toHaveValue(3)
  })

  describe('入力モードの初期値', () => {
    const ready: RosterNeed = { status: 'ready', chaldeaState: {}, materialsForServants: {}, totalNeed: new Map() }
    const inRosterMode = () => !!screen.queryByTestId('event-purpose')

    it('選ぶまでは育成計画の有無で描画のたびに決め、読み込みが終わったら育成ロスターになる（保存しない）', () => {
      rosterMock.value = { status: 'unread' }
      const { rerender } = render(<EventPlannerClient event={boxEvent} />)
      expect(inRosterMode()).toBe(false)

      rosterMock.value = ready
      rerender(<EventPlannerClient event={boxEvent} />)
      expect(inRosterMode()).toBe(true)
      expect(localStorage.getItem(STORAGE_KEYS.EVENTS_BOX_PLAN)).toBeNull()
    })

    it('自分で選んだモードは、育成計画の読み込みが終わっても、開き直しても変わらない', () => {
      rosterMock.value = { status: 'unread' }
      const first = render(<EventPlannerClient event={boxEvent} />)
      fireEvent.click(screen.getByRole('button', { name: '箱数直接指定' }))
      rosterMock.value = ready
      first.rerender(<EventPlannerClient event={boxEvent} />)
      expect(inRosterMode()).toBe(false)
      first.unmount()

      render(<EventPlannerClient event={boxEvent} />)
      expect(inRosterMode()).toBe(false)
      expect(stored()).toEqual({ [boxEvent.id]: { mode: 'boxes' } })
    })

    it('保存したモードが育成ロスターでも、育成計画が無ければ箱数で出し、保存値は書き換えない', () => {
      const saved = JSON.stringify({ [boxEvent.id]: { mode: 'roster' } })
      localStorage.setItem(STORAGE_KEYS.EVENTS_BOX_PLAN, saved)
      rosterMock.value = { status: 'empty' }
      const { rerender } = render(<EventPlannerClient event={boxEvent} />)
      expect(inRosterMode()).toBe(false)
      expect(localStorage.getItem(STORAGE_KEYS.EVENTS_BOX_PLAN)).toBe(saved)

      rosterMock.value = ready
      rerender(<EventPlannerClient event={boxEvent} />)
      expect(inRosterMode()).toBe(true)
    })
  })
})

describe('箱計画の保存値にある、今の箱に無い素材', () => {
  const event: EventPlannerEvent = {
    ...boxEvent,
    id: 80004,
    lotteries: [0, 1, 2].map(boxIndex => ({ boxIndex, costPerBox: 250, contents: [{ itemId: 6501, num: 5, name: '英雄の証' }], rareRewards: [] })),
  }
  const store = (itemDemandInput: Record<string, string>) =>
    localStorage.setItem(STORAGE_KEYS.EVENTS_BOX_PLAN, JSON.stringify({ 80004: { mode: 'items', itemDemandInput } }))

  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  it('欄に出ない素材の保存値は逆算の需要に数えない', async () => {
    store({ 99999: '50' })
    const stale = render(<EventPlannerClient event={event} />)
    await waitFor(() => expect(screen.getByText('欲しい素材の個数')).toBeInTheDocument())
    expect(screen.queryByText(/^必要最小箱数: /)).not.toBeInTheDocument()
    stale.unmount()

    store({ 6501: '7', 99999: '50' })
    render(<EventPlannerClient event={event} />)
    // 7 個は 5 個/箱の 2 箱で足りる。99999 が数えられていれば 3 箱（上限）になる
    await waitFor(() => expect(screen.getByText('必要最小箱数: 2 箱')).toBeInTheDocument())
  })
})

describe('readBoxPlan', () => {
  it('壊れた項目だけ初期値にし、ほかの項目の保存値は使う', () => {
    const plan = readBoxPlan({ ownedCurrency: 'x', openedBoxes: 2, mode: 'zzz', targetBoxes: 150.7 }, 11, true)
    expect(plan.ownedCurrency).toBe(0)
    expect(plan.openedBoxes).toBe(2)
    expect(plan.mode).toBeUndefined()
    // 無制限箱は上限なしの整数にする
    expect(plan.targetBoxes).toBe(150)
  })

  it('箱の数に上限があるイベントでは、保存した目標箱数を箱の数までにする', () => {
    expect(readBoxPlan({ targetBoxes: 150 }, 11, false).targetBoxes).toBe(11)
  })

  it('欲しい素材の個数とボーナスは、壊れた品目だけ除く', () => {
    const plan = readBoxPlan({ itemDemandInput: { 3: '5', 4: 'abc', 5: 7 }, bonus: { 100: 2, 200: -1, x: 3 } }, 11, true)
    expect(plan.itemDemandInput).toEqual({ 3: '5' })
    expect([...plan.bonus]).toEqual([[100, 2]])
  })
})
