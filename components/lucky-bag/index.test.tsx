// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import '../../lib/i18n'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import type { DashboardGacha } from '../../lib/master-data/types'
// 召喚のデータを読むのはページ側なので、ページごと描く
import LuckyBagPicker from '../../app/gacha/page'

const meta = vi.hoisted(
  (): { value: { data: unknown; isLoading: boolean; error: unknown } } => ({
    value: { data: null, isLoading: false, error: null },
  }),
)
vi.mock('../../hooks/use-dashboard-meta', () => ({
  useDashboardMeta: () => meta.value,
}))

const sec = (iso: string) => Date.parse(iso) / 1000
const NOW = sec('2027-01-01T00:00:00+09:00')
const END = sec('2027-01-15T12:59:00+09:00')

const svt = (id: number, className: 'saber' | 'archer' = 'saber') => ({
  id,
  name: `鯖${id}`,
  rarity: 5,
  face: `https://example.com/${id}.png`,
  className,
})

const bag = (
  id: number,
  name: string,
  ids: number[],
  closedAt = END,
): DashboardGacha => ({
  id,
  name: `福袋召喚2027(${name})`,
  banner: '',
  openedAt: NOW,
  closedAt,
  pickupServants: ids.map((i) => svt(i)),
})

const firstMeet = (ids: number[]): DashboardGacha => ({
  ...bag(99, 'x', []),
  name: 'はじめまして★5未召喚福袋召喚',
  pickupServants: ids.map((i) => svt(i, i % 2 ? 'saber' : 'archer')),
})

const serve = (gachas: DashboardGacha[]) => {
  meta.value = {
    data: { events: [], gachas, updatedAt: NOW },
    isLoading: false,
    error: null,
  }
}

const store = (key: string, value: unknown) =>
  localStorage.setItem(key, JSON.stringify(value))
const stored = (key: string): unknown =>
  JSON.parse(localStorage.getItem(key) ?? 'null')
const own = (levels: Record<number, number | null>) => {
  store(
    STORAGE_KEYS.MATERIAL,
    Object.fromEntries(
      Object.keys(levels).map((id) => [id, { disabled: false }]),
    ),
  )
  store(
    STORAGE_KEYS.SERVANT_LEVELS,
    Object.fromEntries(
      Object.entries(levels)
        .filter(([, lv]) => lv !== null)
        .map(([id, npLv]) => [id, { npLv }]),
    ),
  )
}
const want = (...ids: number[]) =>
  store(
    STORAGE_KEYS.GACHA_WANTED,
    Object.fromEntries(ids.map((id) => [id, true])),
  )

const card = (name: string) =>
  screen.getByRole('heading', { name }).closest('li') as HTMLElement
const order = () =>
  within(screen.getByRole('list'))
    .getAllByRole('heading')
    .map((h) => h.textContent)
const face = (scope: HTMLElement, id: number) =>
  within(scope).getByRole('button', {
    name: (label) => label.startsWith(`鯖${id}（`),
  })
const resortButton = () => screen.queryByRole('button', { name: '並べ直す' })
const firstSection = () =>
  screen.getByRole('region', { name: 'はじめまして★5未召喚福袋召喚' })

/** 宝具のデータが無い環境（/api/servant-np が 503）。データがあるときは np.test.tsx で確かめる */
const npFailed = () =>
  screen.findByText(/宝具のデータを読み込めないので、重ねられる騎の数で並べています。/)

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))
  localStorage.clear()
  vi.setSystemTime(NOW * 1000)
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('福袋選び: ページの状態', () => {
  it('福袋の数と、最も早い終了日時を日本時間で出し、終了した福袋は外す', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    serve([
      bag(1, 'A', [1], sec('2027-01-20T12:59:00+09:00')),
      bag(2, 'B', [2]),
      bag(3, '終了', [3], NOW),
      { ...bag(4, 'x', [4]), name: 'ピックアップ召喚' },
    ])
    render(<LuckyBagPicker />)
    expect(
      screen.getByText(/開催中の福袋 2種（1月15日 12:59 まで）/),
    ).toBeInTheDocument()
    expect(order()).toEqual(['A', 'B'])
  })

  it('開いたまま終了時刻を過ぎた福袋は消え、残りの順が同じなら「並べ直す」を出さない', () => {
    vi.useFakeTimers({ now: NOW * 1000 })
    serve([bag(1, 'A', [1], NOW + 30), bag(2, 'B', [2]), bag(3, 'C', [3])])
    render(<LuckyBagPicker />)
    expect(order()).toEqual(['A', 'B', 'C'])
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(order()).toEqual(['B', 'C'])
    expect(screen.getByText(/開催中の福袋 2種/)).toBeInTheDocument()
    expect(resortButton()).toBeNull()
  })

  it('読み込み中は骨組みだけを出す', () => {
    meta.value = { data: null, isLoading: true, error: null }
    render(<LuckyBagPicker />)
    expect(
      screen.getByRole('status', { name: '読み込み中' }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/福袋/)).toBeNull()
  })

  it('福袋の開催が無いときは1文だけで、一覧と並び順を出さない', () => {
    serve([])
    render(<LuckyBagPicker />)
    expect(screen.getByText('開催中の召喚はありません。')).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['取得に失敗', { data: null, isLoading: false, error: new Error('x') }],
    [
      '元データが無い（updatedAt: 0）',
      {
        data: { events: [], gachas: [], updatedAt: 0 },
        isLoading: false,
        error: null,
      },
    ],
  ])('%sときは読み込めなかったと出し、開催が無い文は出さない', (_, value) => {
    meta.value = value
    render(<LuckyBagPicker />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      '開催中の召喚を読み込めませんでした',
    )
    expect(screen.queryByText('開催中の召喚はありません。')).toBeNull()
  })

  it('所持が1騎も無いときは、案内と育成素材計算機へのリンクを出す', () => {
    serve([bag(1, 'A', [1])])
    render(<LuckyBagPicker />)
    expect(
      screen.getByText(
        /所持サーヴァントを入れると、手持ちに合わせて並びます。/,
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: '育成素材計算機で所持を入れる' }),
    ).toHaveAttribute('href', '/material')
  })

  it('対象★5が空の福袋は、最後にデータが無いことと一緒に出す', () => {
    serve([bag(1, '空', []), bag(2, 'B', [2])])
    render(<LuckyBagPicker />)
    expect(order()).toEqual(['B', '空'])
    expect(card('空')).toHaveTextContent('対象のデータがまだありません。')
  })

  it('括弧の無い名前は元の名前のまま出す', () => {
    serve([{ ...bag(1, 'x', [1]), name: '11周年記念福袋召喚C.A.生徒会' }])
    render(<LuckyBagPicker />)
    expect(order()).toEqual(['11周年記念福袋召喚C.A.生徒会'])
  })

  it('開いただけでは、所持・宝具Lv・印・並び順を書かない', () => {
    const material = '{"1":{"disabled":false},"all":{"disabled":true}}'
    localStorage.setItem(STORAGE_KEYS.MATERIAL, material)
    serve([bag(1, 'A', [1]), firstMeet([1, 2])])
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    render(<LuckyBagPicker />)
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.getItem(STORAGE_KEYS.MATERIAL)).toBe(material)
    setItem.mockRestore()
  })
})

describe('福袋選び: 手持ちと騎数', () => {
  it('未所持・宝具Lv・所持を出し、未所持の騎数を分母つきで出す', () => {
    own({ 2: 2, 3: null })
    serve([bag(1, 'A', [1, 2, 3])])
    render(<LuckyBagPicker />)
    const a = card('A')
    expect(face(a, 1)).toHaveAccessibleName('鯖1（セイバー）未所持 ほしい')
    expect(face(a, 2)).toHaveAccessibleName('鯖2（セイバー）宝具2 ほしい')
    expect(face(a, 3)).toHaveAccessibleName('鯖3（セイバー）所持 ほしい')
    expect(a).toHaveTextContent('未所持 3騎中1騎')
    expect(a).not.toHaveTextContent('ほしい 0騎')
    expect(a.textContent).not.toMatch(/[%％]/)
  })

  it('宝具のデータを読めなければ「重ねられる」騎数で並べ、並びも切り替えて保存する', async () => {
    own({ 4: 1, 5: 3, 6: 5 })
    serve([bag(1, 'A', [1, 2, 3]), bag(2, 'B', [4, 5, 6])])
    render(<LuckyBagPicker />)
    expect(order()).toEqual(['A', 'B'])
    fireEvent.click(screen.getByRole('button', { name: '宝具を重ねたい順' }))
    await npFailed()
    expect(order()).toEqual(['B', 'A'])
    expect(face(card('B'), 5)).toHaveAccessibleName('鯖5（セイバー）宝具3 ほしい')
    expect(card('B')).toHaveTextContent('重ねられる 3騎中2騎')
    expect(stored(STORAGE_KEYS.LUCKY_BAG_SORT_MODE)).toBe('np')
    expect(screen.queryByText(/宝具Lv が未入力/)).toBeNull()
  })

  it('宝具を重ねたい順で宝具Lv が未入力の所持がいれば、その旨を出す', async () => {
    own({ 1: null })
    store(STORAGE_KEYS.LUCKY_BAG_SORT_MODE, 'np')
    serve([bag(1, 'A', [1])])
    render(<LuckyBagPicker />)
    await npFailed()
    expect(
      screen.getByText(/宝具Lv が未入力の所持サーヴァントは、宝具1とみなしています。/),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: '育成素材計算機で宝具Lv を入れる' }),
    ).toHaveAttribute('href', '/material')
  })
})

describe('福袋選び: ほしいと並べ直し', () => {
  const bags = () => serve([bag(1, 'A', [1, 2, 3]), bag(2, 'B', [4, 5, 1])])

  it('2つの福袋に入るサーヴァントの印は両方に付き、開き直しても残る', () => {
    bags()
    const first = render(<LuckyBagPicker />)
    fireEvent.click(face(card('A'), 1))
    for (const name of ['A', 'B']) {
      expect(face(card(name), 1)).toHaveAttribute('aria-pressed', 'true')
      expect(card(name)).toHaveTextContent('ほしい 1騎')
    }
    fireEvent.click(face(card('B'), 4))
    expect(order()).toEqual(['A', 'B'])
    first.unmount()

    const { data } = meta.value
    meta.value = { data: null, isLoading: true, error: null }
    const second = render(<LuckyBagPicker />)
    meta.value = { data, isLoading: false, error: null }
    second.rerender(<LuckyBagPicker />)
    expect(face(card('B'), 1)).toHaveAttribute('aria-pressed', 'true')
    expect(order()).toEqual(['B', 'A'])
  })

  it('押しても並びは変わらず「並べ直す」が出て、押すと順が変わり見出しへ移って消える', () => {
    bags()
    render(<LuckyBagPicker />)
    expect(resortButton()).toBeNull()
    fireEvent.click(face(card('B'), 4))
    expect(order()).toEqual(['A', 'B'])
    expect(card('B')).toHaveTextContent('ほしい 1騎')
    fireEvent.click(resortButton() as HTMLElement)
    expect(order()).toEqual(['B', 'A'])
    const heading = screen.getByRole('heading', { name: '福袋の一覧 2種' })
    expect(heading).toHaveFocus()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'instant',
      block: 'start',
    })
    expect(resortButton()).toBeNull()
  })

  it('別のタブで並び順を変えたら、その順に並べ直す', async () => {
    own({ 4: 1, 5: 1 })
    bags()
    render(<LuckyBagPicker />)
    expect(order()).toEqual(['A', 'B'])
    act(() => {
      store(STORAGE_KEYS.LUCKY_BAG_SORT_MODE, 'np')
      window.dispatchEvent(
        new StorageEvent('storage', { key: STORAGE_KEYS.LUCKY_BAG_SORT_MODE }),
      )
    })
    await npFailed()
    expect(order()).toEqual(['B', 'A'])
    expect(resortButton()).toBeNull()
  })

  it('並びに影響しない印では「並べ直す」を出さない', () => {
    bags()
    render(<LuckyBagPicker />)
    fireEvent.click(face(card('A'), 2))
    expect(card('A')).toHaveTextContent('ほしい 1騎')
    expect(resortButton()).toBeNull()
  })

  it('すべて外すは画面に出ている印だけを外し、「元に戻す」で戻せる', async () => {
    want(1, 4, 777)
    bags()
    render(<LuckyBagPicker />)
    fireEvent.click(screen.getByRole('button', { name: 'ほしいをすべて外す' }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('2騎の「ほしい」を外します')
    fireEvent.click(within(dialog).getByRole('button', { name: 'すべて外す' }))
    expect(stored(STORAGE_KEYS.GACHA_WANTED)).toEqual({ '777': true })
    expect(screen.getByText('すべて外しました')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '元に戻す' })).toHaveFocus(),
    )
    fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
    expect(stored(STORAGE_KEYS.GACHA_WANTED)).toEqual({
      '1': true,
      '4': true,
      '777': true,
    })
    expect(face(card('B'), 4)).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull()
  })

  it('すべて外して並びが古くなったら、「元に戻す」と「並べ直す」を両方出す', () => {
    want(4)
    bags()
    render(<LuckyBagPicker />)
    expect(order()).toEqual(['B', 'A'])
    fireEvent.click(screen.getByRole('button', { name: 'ほしいをすべて外す' }))
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'すべて外す',
      }),
    )
    expect(screen.getByRole('button', { name: '元に戻す' })).toBeInTheDocument()
    fireEvent.click(resortButton() as HTMLElement)
    expect(order()).toEqual(['A', 'B'])
    expect(resortButton()).toBeNull()
  })

  it('すべて外した後に印を付けると「元に戻す」は消える', () => {
    want(1)
    bags()
    render(<LuckyBagPicker />)
    fireEvent.click(screen.getByRole('button', { name: 'ほしいをすべて外す' }))
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'すべて外す',
      }),
    )
    fireEvent.click(face(card('A'), 2))
    expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull()
  })
})

describe('福袋選び: はじめまして福袋', () => {
  it('未所持のうちの「ほしい」を数え、所持しているサーヴァントの印は数えない', () => {
    own({ 1: 1, 2: 1 })
    want(1, 3)
    serve([firstMeet([1, 2, 3, 4, 5])])
    render(<LuckyBagPicker />)
    expect(firstSection()).toHaveTextContent('未所持 3騎のうち、ほしい 1騎')
    expect(firstSection()).toHaveTextContent(
      '未召喚の★5から1騎が、均等な確率で来ます。',
    )
    expect(
      within(firstSection())
        .getAllByRole('heading', { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(['セイバー 2騎', 'アーチャー 1騎'])
    expect(firstSection().querySelector('details')).not.toHaveAttribute('open')
  })

  it('ここで付けた印は下の福袋にも付く', () => {
    serve([firstMeet([1, 2]), bag(1, 'A', [1])])
    render(<LuckyBagPicker />)
    fireEvent.click(face(firstSection(), 1))
    expect(face(card('A'), 1)).toHaveAttribute('aria-pressed', 'true')
    expect(firstSection()).toHaveTextContent('未所持 2騎のうち、ほしい 1騎')
  })

  it('クラスの無い古いデータでも、クラス名を省いて出し「その他」にまとめる', () => {
    const old = (b: DashboardGacha): DashboardGacha => ({
      ...b,
      pickupServants: b.pickupServants.map((s) => ({
        ...s,
        className: undefined,
      })),
    })
    serve([old(firstMeet([1])), old(bag(1, 'A', [1]))])
    render(<LuckyBagPicker />)
    expect(
      within(firstSection()).getByRole('heading', { level: 4 }),
    ).toHaveTextContent(/^その他 1騎$/)
    for (const scope of [firstSection(), card('A')]) {
      const button = within(scope).getByRole('button', {
        name: '鯖1 未所持 ほしい',
      })
      expect(button.querySelectorAll('img')).toHaveLength(1)
    }
  })

  it('対象をすべて所持しているときは、新しいサーヴァントが来ないと出す', () => {
    own({ 1: 1 })
    serve([firstMeet([1])])
    render(<LuckyBagPicker />)
    expect(firstSection()).toHaveTextContent(
      '引いても新しいサーヴァントは来ません',
    )
    expect(within(firstSection()).queryByRole('button')).toBeNull()
  })
})
