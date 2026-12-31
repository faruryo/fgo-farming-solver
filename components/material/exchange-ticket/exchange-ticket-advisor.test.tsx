// @vitest-environment jsdom
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ExchangeTicketAdvisor } from './exchange-ticket-advisor'
import type { Item } from '../../../interfaces/atlas-academy'
import type { Drops } from '../../../lib/get-drops'
import type { ExchangeTicket } from '../../../lib/exchange-tickets'
import type { DenominatorMode } from '../../../lib/material-selection-advisor'

vi.mock('react-i18next', async () => (await import('../../i18n-test-utils')).translationMock())

const unix = (iso: string) => Date.parse(iso) / 1000

const ticket = (id: string, name: string, endedAt: string, itemIds = ['101', '102', '103', '104']): ExchangeTicket => ({
  id,
  name,
  icon: `https://static.atlasacademy.io/JP/Items/icon-${id}.png`,
  endedAt: unix(endedAt),
  itemIds,
})

const XMAS = ticket('901', 'クリスマス2026交換券', '2027-01-07T12:59:59+09:00')
const OCT = ticket('910', '10月交換券(2026)', '2027-01-31T23:59:59+09:00', ['103', '104'])
const DEC = ticket('912', '12月交換券(2026)', '2027-03-31T23:59:59+09:00')
const TICKETS = [XMAS, OCT, DEC]

// AP で、101 は1個40、102 は30、103 は80（101 のクエストでも落ちる）。104 は落ちない。105 は券に無い素材
const MATERIALS = [
  { atlasId: 101, shortId: 'a', name: '歯車' },
  { atlasId: 102, shortId: 'b', name: '鋭刃' },
  { atlasId: 103, shortId: 'c', name: '八連双晶' },
  { atlasId: 104, shortId: 'd', name: '落ちない石' },
  { atlasId: 105, shortId: 'z', name: '別の素材' },
]
const DROPS: Drops = {
  items: MATERIALS.map((m) => ({
    id: m.shortId,
    atlasId: m.atlasId,
    name: m.name,
    shortName: m.name,
    category: '銅素材',
    largeCategory: '強化素材',
  })),
  quests: [
    { id: 'Q1', section: 'Free', area: 'x', name: 'Q1', ap: 20 },
    { id: 'Q2', section: 'Free', area: 'x', name: 'Q2', ap: 30 },
  ],
  drop_rates: [
    { quest_id: 'Q1', item_id: 'a', drop_rate: 0.5 },
    { quest_id: 'Q2', item_id: 'b', drop_rate: 1 },
    { quest_id: 'Q1', item_id: 'c', drop_rate: 0.25 },
    { quest_id: 'Q1', item_id: 'z', drop_rate: 1 },
  ],
  campaigns: [],
}

const ITEMS = new Map(
  MATERIALS.map((m) => [String(m.atlasId), { id: m.atlasId, name: m.name, icon: `item-${m.atlasId}` } as Item]),
)

type Possession = Record<string, number | undefined>

type HarnessProps = {
  tickets?: ExchangeTicket[]
  initial?: Possession
  required?: Record<string, number>
  drops?: Drops
  isLoading?: boolean
  purpose?: 'training' | 'reserve'
  mode?: DenominatorMode
}

let current: Possession = {}
let change: (id: string, value: number | undefined) => void = () => {}
const onChange = vi.fn()

// result.tsx の onChange と同じく、未入力はキーごと消す
const withCount = (prev: Possession, id: string, value: number | undefined): Possession => {
  const rest = Object.fromEntries(Object.entries(prev).filter(([key]) => key !== id))
  return value === undefined ? rest : { ...rest, [id]: value }
}

const Harness = ({
  tickets = TICKETS,
  initial = {},
  required = { '101': 10, '102': 6, '103': 2, '104': 3 },
  drops = DROPS,
  isLoading = false,
  purpose = 'training',
  mode = 'ap',
}: HarnessProps) => {
  const [possession, setPossession] = useState<Possession>(initial)
  useEffect(() => {
    current = possession
    change = (id, value) => setPossession((prev) => withCount(prev, id, value))
  })
  const countFor = (record: Possession, id: string): number => Reflect.get(record, id) ?? 0
  const deficiencyFor = (id: string) => Math.max(0, countFor(required, id) - countFor(possession, id))
  const dropItemByAtlasId = new Map(drops.items.map((it) => [String(it.atlasId), it]))
  const fullNeed = Object.fromEntries(
    drops.items
      .filter((it) => purpose !== 'reserve' || possession[String(it.atlasId)] !== undefined)
      .map((it) => [it.id, deficiencyFor(String(it.atlasId))]),
  )
  return (
    <ExchangeTicketAdvisor
      tickets={tickets}
      itemsById={ITEMS}
      dropItemByAtlasId={dropItemByAtlasId}
      drops={{ ...drops, isLoading }}
      questIds={drops.quests.map((q) => q.id)}
      fullNeed={fullNeed}
      deficiencyFor={deficiencyFor}
      possession={possession}
      onPossessionChange={(id, value) => {
        onChange(id, value)
        change(id, value)
      }}
      mode={mode}
      purpose={purpose}
    />
  )
}

const setup = (props: HarnessProps = {}) => {
  const user = userEvent.setup()
  const view = render(<Harness {...props} />)
  return { user, ...view }
}

type User = ReturnType<typeof userEvent.setup>

const picker = () => screen.getByRole('combobox', { name: '交換券' })

const choose = async (user: User, name: string) => {
  await user.click(picker())
  await user.click(await screen.findByRole('option', { name: (label) => label.includes(name) }))
}

const row = (name: string) => screen.getByText(name, { selector: 'li div' }).closest('li') as HTMLElement
const rowNames = () => screen.getAllByRole('listitem').map((li) => li.querySelector('.font-semibold')?.textContent)
const countInput = (name = DEC.name) => screen.getByRole('textbox', { name: `${name}の枚数` })
const exchangeButton = (name: string) => screen.getByRole('button', { name: `${name}を交換した` })
const qtyInput = () => screen.getByRole('textbox', { name: /^交換した数/ })
const afterInput = () => screen.getByRole('textbox', { name: '交換後の所持数' })
const commitButton = () => screen.getByRole('button', { name: '反映する' })
const undoButton = () => screen.queryByRole('button', { name: '元に戻す' })

const type = async (user: User, input: HTMLElement, value: string) => {
  await user.clear(input)
  if (value) await user.type(input, value)
}

const HINT = '持っている枚数を入れると、何個もらうとよいかが出ます。'
const NO_GAIN = /今の育成では、どれをもらっても周回は減りません/
const LEFTOVER = /残り\d+枚は/
const UNKNOWN = /所持数が未入力の素材は比べられません/

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-01T12:00:00+09:00'))
  onChange.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('券を選ぶ欄', () => {
  it('開いた直後は欄と案内だけで、素材は出ない', () => {
    setup()
    expect(picker()).toHaveTextContent('交換券を選ぶ')
    expect(screen.getByText('選ぶと、どれをもらうとよいかが出ます。')).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('期限の順に並び、選択肢と閉じた欄にアイコン・短い名前・枚数・期限が出る', async () => {
    const { user } = setup({ initial: { '912': 8 } })
    await user.click(picker())
    const options = await screen.findAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual([
      'クリスマス20260枚・1/7まで',
      '10月(2026)0枚・1/31まで',
      '12月(2026)8枚・3/31まで',
    ])
    expect(options[2].querySelector('img')).toHaveAttribute('alt', '')
    expect(options[2].querySelector('img')?.getAttribute('src')).toContain('icon-912')

    await user.click(options[2])
    expect(picker()).toHaveTextContent('12月(2026)8枚・3/31まで')
    expect(picker().querySelector('img')?.getAttribute('src')).toContain('icon-912')
    expect(screen.queryByText('選ぶと、どれをもらうとよいかが出ます。')).toBeNull()
  })

  it('選ぶと素材が出て、切り替わる', async () => {
    const { user } = setup()
    await choose(user, '12月')
    expect(rowNames()).toEqual(['歯車', '鋭刃', '八連双晶', '落ちない石'])
    await choose(user, '10月')
    expect(rowNames()).toEqual(['八連双晶', '落ちない石'])
  })

  it('枚数を入れると選択肢の枚数も変わり、空にすると未入力、整数でない値は保存しない', async () => {
    const { user } = setup()
    await choose(user, '12月')
    await type(user, countInput(), '8')
    expect(current['912']).toBe(8)
    expect(picker()).toHaveTextContent('8枚・3/31まで')
    await type(user, countInput(), '')
    expect(current).not.toHaveProperty('912')
    await type(user, countInput(), '-3')
    await type(user, countInput(), '2.5')
    expect(Object.values(current).every((v) => Number.isInteger(v) && (v as number) >= 0)).toBe(true)
    expect(onChange.mock.calls.every(([, v]) => v === undefined || (Number.isInteger(v) && v >= 0))).toBe(true)
  })

  it('期限が7日以内で持っている券の1行は、選ぶと消える', async () => {
    const { user } = setup({ initial: { '901': 25, '912': 8 } })
    const line = 'クリスマス2026交換券（25枚）は 1/7 12:59まで'
    expect(screen.getByText(line)).toBeInTheDocument()
    expect(screen.queryByText(/12月交換券\(2026\)（8枚）は/)).toBeNull()
    await choose(user, 'クリスマス')
    expect(screen.queryByText(line)).toBeNull()
    // 見出しは時刻まで
    expect(screen.getByText('1/7 12:59まで')).toBeInTheDocument()
  })

  it.each([{}, { '901': 0 }])('持っていない券の期限は欄の外に出さない %o', (initial) => {
    setup({ initial })
    expect(screen.queryByText(/（\d+枚）は/)).toBeNull()
  })

  it('ちょうど7日後は出し、7日を超えると出さない。23:59 は日付だけ', () => {
    vi.setSystemTime(new Date('2027-01-24T23:59:59+09:00'))
    const { unmount } = setup({ tickets: [OCT], initial: { '910': 1 } })
    expect(screen.getByText('10月交換券(2026)（1枚）は 1/31まで')).toBeInTheDocument()
    unmount()
    vi.setSystemTime(new Date('2027-01-24T23:59:58+09:00'))
    setup({ tickets: [OCT], initial: { '910': 1 } })
    expect(screen.queryByText(/（1枚）は/)).toBeNull()
  })
})

describe('素材の行とお知らせ', () => {
  const open = async (props: HarnessProps = {}) => {
    const view = setup(props)
    await choose(view.user, '12月')
    return view
  }

  it('減る量の多い順に、所持・不足・減る量・おすすめを出す', async () => {
    await open({ initial: { '912': 8, '101': 0 } })
    expect(rowNames()).toEqual(['歯車', '鋭刃', '八連双晶', '落ちない石'])
    expect(row('歯車')).toHaveTextContent('所持 0不足 101個で約40AP減る')
    expect(row('歯車')).toHaveTextContent('おすすめ 6個')
    expect(row('鋭刃')).toHaveTextContent('所持 未入力不足 61個で約30AP減る')
    expect(row('鋭刃')).toHaveTextContent('おすすめ 2個')
    expect(row('八連双晶')).toHaveTextContent('ほかの周回のついでに揃う')
    expect(row('八連双晶')).not.toHaveTextContent('おすすめ')
    expect(row('落ちない石')).toHaveTextContent('不足 3フリークエストで落ちないので比べられない')
    expect(screen.queryByText(HINT)).toBeNull()
    expect(screen.queryByText(NO_GAIN)).toBeNull()
    expect(screen.queryByText(LEFTOVER)).toBeNull()
  })

  it('周回数の切り替えに従い、小数第1位まで出す', async () => {
    const drops = { ...DROPS, drop_rates: [{ quest_id: 'Q1', item_id: 'a', drop_rate: 0.55 }] }
    await open({ drops, mode: 'turn' })
    expect(row('歯車')).toHaveTextContent('1個で約1.8周回減る')
  })

  it.each([{}, { '912': 0 }])('0枚の券はおすすめと「交換した」を出さず、減る量は出す %o', async (initial) => {
    await open({ initial })
    expect(screen.getByText(HINT)).toBeInTheDocument()
    expect(row('歯車')).toHaveTextContent('1個で約40AP減る')
    expect(screen.queryByText(/おすすめ \d/)).toBeNull()
    expect(screen.queryByRole('button', { name: /を交換した$/ })).toBeNull()
    expect(screen.queryByText(LEFTOVER)).toBeNull()
  })

  it('券が余ると残りの枚数を示し、ほかと一緒だと減る素材にもおすすめを付ける', async () => {
    await open({ initial: { '912': 25 } })
    expect(row('八連双晶')).toHaveTextContent('ほかのおすすめと一緒に交換すると減る')
    expect(row('八連双晶')).toHaveTextContent('おすすめ 2個')
    expect(row('歯車')).not.toHaveTextContent('ほかのおすすめと一緒に')
    expect(screen.getByText('残り7枚は、どれをもらっても今の育成では周回が減りません。')).toBeInTheDocument()
  })

  it('期限の近い券に先に割り当てる', async () => {
    const { user } = await open({ initial: { '901': 25, '912': 8 } })
    expect(screen.queryByText(/おすすめ \d/)).toBeNull()
    await choose(user, 'クリスマス')
    expect(row('歯車')).toHaveTextContent('おすすめ 10個')
  })

  it('どれも減らないときは、自力のコストの大きい順にコストを出す', async () => {
    await open({ initial: { '912': 3, '101': 10, '102': 6, '103': 2 } })
    expect(screen.getByText(NO_GAIN)).toBeInTheDocument()
    expect(screen.queryByText(LEFTOVER)).toBeNull()
    expect(rowNames()).toEqual(['八連双晶', '歯車', '鋭刃', '落ちない石'])
    expect(row('八連双晶')).toHaveTextContent('足りている自力だと1個 約80AP')
    expect(row('落ちない石')).toHaveTextContent('フリークエストで落ちないので比べられない')
  })

  it('どれも減らないときは、ついでに揃う素材も自力のコストを出す', async () => {
    await open({ initial: { '912': 3 }, required: { '103': 2, '105': 100 } })
    expect(row('八連双晶')).toHaveTextContent('不足 2自力だと1個 約80AP')
  })

  it.each([
    [true, 'ドロップ率を読み込んでいます。'],
    [false, 'ドロップ率を取得できなかったため、どれが得かを比べられません。'],
  ])('ドロップのデータが無いとき（読み込み中=%s）は比べない', async (isLoading, message) => {
    await open({ drops: { items: [], quests: [], drop_rates: [], campaigns: [] }, isLoading, initial: { '912': 8 } })
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(row('歯車')).toHaveTextContent('所持 未入力不足 10')
    expect(exchangeButton('歯車')).toBeInTheDocument()
    expect(screen.queryByText(/落ちないので|約|ついで|おすすめ \d/)).toBeNull()
    expect(screen.queryByText(NO_GAIN)).toBeNull()
    expect(screen.queryByText(LEFTOVER)).toBeNull()
  })

  it('育成の評価では、未入力の素材も不足を出して比べる', async () => {
    await open({ initial: { '912': 8 } })
    expect(row('歯車')).toHaveTextContent('所持 未入力不足 101個で約40AP減る')
    expect(screen.queryByText(UNKNOWN)).toBeNull()
  })

  it('備えの評価では、未入力の素材に不足も説明も出さず、どれも減らない・残りとは言わない', async () => {
    await open({ initial: { '912': 25, '102': 0 }, purpose: 'reserve' })
    expect(row('歯車').textContent).toBe('歯車所持 未入力交換した')
    expect(row('落ちない石').textContent).toBe('落ちない石所持 未入力交換した')
    expect(row('鋭刃')).toHaveTextContent('おすすめ 6個')
    expect(screen.getByText(UNKNOWN)).toBeInTheDocument()
    expect(screen.queryByText(NO_GAIN)).toBeNull()
    expect(screen.queryByText(LEFTOVER)).toBeNull()
  })

  it('未入力の素材があるうちは、ほかの素材がどれも減らなくても自力のコストに切り替えない', async () => {
    await open({ initial: { '103': 0, '105': 0 }, required: { '103': 2, '105': 100 }, purpose: 'reserve' })
    expect(row('八連双晶')).toHaveTextContent('ほかの周回のついでに揃う')
    expect(screen.queryByText(/自力だと/)).toBeNull()
    expect(screen.queryByText(NO_GAIN)).toBeNull()
  })
})

describe('交換の記録と元に戻す', () => {
  // 101 は所持12・不足6。券8枚のおすすめは 101 が6個、102 が2個
  const START = { '912': 8, '101': 12 }
  const REQUIRED = { '101': 18, '102': 6, '104': 3 }
  const open = async (initial: Possession = START) => {
    const view = setup({ initial, required: REQUIRED })
    await choose(view.user, '12月')
    return view
  }

  it('おすすめと違う個数で反映すると、所持数と枚数が変わり、おすすめが計算し直される', async () => {
    const { user } = await open()
    await user.click(exchangeButton('歯車'))
    expect(qtyInput()).toHaveValue('6')
    expect(qtyInput()).toHaveFocus()
    expect(afterInput()).toHaveValue('18')
    expect(screen.queryByRole('button', { name: '歯車を交換した' })).toBeNull()
    await type(user, qtyInput(), '4')
    expect(afterInput()).toHaveValue('16')
    expect(onChange).not.toHaveBeenCalled()

    await user.click(commitButton())
    expect(current).toEqual({ '912': 4, '101': 16 })
    expect(screen.queryByRole('group')).toBeNull()
    expect(row('歯車')).toHaveTextContent('所持 16不足 2')
    expect(row('歯車')).toHaveTextContent('おすすめ 2個')
    expect(screen.getByRole('status')).toHaveTextContent('歯車 +4（所持 12→16）')
    expect(undoButton()).toHaveFocus()
  })

  it('1未満や枚数を超える個数は反映できない', async () => {
    const { user } = await open()
    await user.click(exchangeButton('歯車'))
    await type(user, qtyInput(), '9')
    expect(screen.getByRole('alert')).toHaveTextContent('持っている8枚を超えています')
    expect(commitButton()).toBeDisabled()
    expect(screen.getByRole('button', { name: '1増やす' })).toBeDisabled()
    await type(user, qtyInput(), '8')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(commitButton()).toBeEnabled()
    for (const value of ['0', '', '1.5']) {
      await type(user, qtyInput(), value)
      expect(commitButton()).toBeDisabled()
    }
    await type(user, qtyInput(), '1')
    expect(screen.getByRole('button', { name: '1減らす' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '1増やす' }))
    expect(qtyInput()).toHaveValue('2')
    expect(afterInput()).toHaveValue('14')
    await user.click(screen.getByRole('button', { name: '1減らす' }))
    expect(qtyInput()).toHaveValue('1')
  })

  it('おすすめの無い素材は1個から始まる', async () => {
    const { user } = await open()
    await user.click(exchangeButton('落ちない石'))
    expect(qtyInput()).toHaveValue('1')
  })

  it('やめると何も変わらず、「交換した」に戻る', async () => {
    const { user } = await open()
    await user.click(exchangeButton('歯車'))
    await type(user, qtyInput(), '4')
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(onChange).not.toHaveBeenCalled()
    expect(current).toEqual(START)
    expect(exchangeButton('歯車')).toHaveFocus()
  })

  it('交換後の所持数を直して反映できる', async () => {
    const { user } = await open()
    await user.click(exchangeButton('歯車'))
    await type(user, afterInput(), '20')
    await user.click(commitButton())
    expect(current).toEqual({ '912': 2, '101': 20 })
  })

  it('未入力の素材は交換後の所持数を入れるまで反映できず、元に戻すと未入力になる', async () => {
    const { user } = await open()
    await user.click(exchangeButton('鋭刃'))
    expect(afterInput()).toHaveValue('')
    expect(screen.getByText('今は未入力')).toBeInTheDocument()
    expect(screen.getByText('ゲームに出ている所持数を入れてください')).toBeInTheDocument()
    await type(user, qtyInput(), '3')
    expect(afterInput()).toHaveValue('')
    expect(commitButton()).toBeDisabled()
    await type(user, afterInput(), '5')
    await user.click(commitButton())
    expect(current).toEqual({ ...START, '912': 5, '102': 5 })
    expect(screen.getByRole('status')).toHaveTextContent('鋭刃 +3（所持 未入力→5）')

    await user.click(undoButton() as HTMLElement)
    expect(current).toEqual(START)
    expect(current).not.toHaveProperty('102')
    expect(undoButton()).toBeNull()
    expect(countInput()).toHaveFocus()
  })

  it('開いている間に枚数が変わると下書きを作り直し、入力中の欄からフォーカスを奪わない', async () => {
    const { user } = await open()
    await user.click(exchangeButton('歯車'))
    await type(user, qtyInput(), '4')
    await type(user, countInput(), '3')
    expect(countInput()).toHaveFocus()
    expect(qtyInput()).toHaveValue('3')
    act(() => change('101', 15))
    expect(afterInput()).toHaveValue('18')
  })

  it('おすすめが変わると、触っていない個数はおすすめに従い、打った個数は残る', async () => {
    const { user, rerender } = await open()
    const recommend = (n: number, mode: DenominatorMode) => {
      rerender(<Harness initial={START} required={{ ...REQUIRED, '101': 12 + n }} mode={mode} />)
      expect(row('歯車')).toHaveTextContent(`おすすめ ${n}個`)
      expect(qtyInput()).toHaveFocus()
    }
    await user.click(exchangeButton('歯車'))
    recommend(3, 'ap')
    expect(qtyInput()).toHaveValue('3')
    expect(afterInput()).toHaveValue('15')
    await type(user, qtyInput(), '4')
    recommend(2, 'turn')
    expect(qtyInput()).toHaveValue('4')
    expect(afterInput()).toHaveValue('16')
  })

  it('券を切り替えると編集欄は閉じる', async () => {
    const { user } = await open()
    await user.click(exchangeButton('歯車'))
    await choose(user, '10月')
    await choose(user, '12月')
    expect(screen.queryByRole('group')).toBeNull()
  })

  const commit = async (initial?: Possession) => {
    const view = await open(initial)
    await view.user.click(exchangeButton('歯車'))
    await view.user.click(commitButton())
    return view
  }

  it('元に戻すと、素材も券も確定前に戻る', async () => {
    const { user } = await commit()
    expect(current).toEqual({ '912': 2, '101': 18 })
    await user.click(undoButton() as HTMLElement)
    expect(current).toEqual(START)
  })

  it.each(['101', '912'])('確定後に %s を直すと「元に戻す」は消える', async (id) => {
    await commit()
    act(() => change(id, 7))
    expect(undoButton()).toBeNull()
    expect(current).toHaveProperty(id, 7)
  })

  it('一度消えた「元に戻す」は、確定後と同じ値に戻しても復活しない', async () => {
    await commit()
    act(() => change('101', 7))
    act(() => change('101', 18))
    expect(current).toEqual({ '912': 2, '101': 18 })
    expect(undoButton()).toBeNull()
  })

  it('使い切って0枚になった枚数を未入力に消すと「元に戻す」は消える', async () => {
    const { user } = await commit({ '912': 6, '101': 12 })
    expect(undoButton()).not.toBeNull()
    await user.clear(countInput())
    expect(current).not.toHaveProperty('912')
    expect(undoButton()).toBeNull()
  })

  it('券を切り替えて戻っても使える', async () => {
    const { user } = await commit()
    await choose(user, '10月')
    expect(undoButton()).toBeNull()
    await choose(user, '12月')
    expect(within(screen.getByRole('status')).getByRole('button', { name: '元に戻す' })).toBeInTheDocument()
  })

  it('券を使い切っても「元に戻す」が使える', async () => {
    const { user } = await commit({ '912': 6, '101': 12 })
    expect(current['912']).toBe(0)
    expect(picker()).toHaveTextContent('12月(2026)0枚')
    expect(screen.queryByText(HINT)).toBeNull()
    expect(screen.queryByRole('button', { name: /を交換した$/ })).toBeNull()
    await user.click(undoButton() as HTMLElement)
    expect(current).toEqual({ '912': 6, '101': 12 })
  })
})
