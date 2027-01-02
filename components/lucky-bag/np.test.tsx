// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import '../../lib/i18n'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import type { DashboardGacha } from '../../lib/master-data/types'
import { QUEST_WAVES_VERSION } from '../../lib/quest-waves/types'
import { SERVANT_NP_VERSION, type ServantNp } from '../../lib/servant-np/types'
// 召喚のデータを読むのはページ側なので、ページごと描く
import LuckyBagPicker from '../../app/gacha/page'

const NOW = Date.parse('2027-01-01T00:00:00+09:00') / 1000
const meta = vi.hoisted((): { value: unknown } => ({ value: null }))
vi.mock('../../hooks/use-dashboard-meta', () => ({
  useDashboardMeta: () => ({ data: meta.value, isLoading: false, error: null }),
}))

const rates = (base: number) => [base, base * 1.33, base * 1.46, base * 1.53, base * 1.6]
const svt = (id: number, base: number, range: 'all' | 'one', extra: Partial<ServantNp> = {}): [number, ServantNp] => [
  id,
  {
    name: `鯖${id}`,
    className: 'saber',
    rarity: 5,
    attribute: 'human',
    atk: [1],
    attacks: base > 0 ? [{ range, power: rates(base) }] : [],
    specials: [],
    versus: { np: [], skill: [] },
    party: { boost: 1, charge: 0, card: null },
    support: [],
    ...extra,
  },
]

const DATA = {
  affinity: {},
  attributeAffinity: {},
  etag: null,
  updatedAt: '',
  servants: Object.fromEntries([
    svt(11, 300, 'all'),
    svt(12, 290, 'all'),
    svt(13, 280, 'all'),
    svt(21, 130, 'one'),
    svt(22, 120, 'one'),
    svt(23, 110, 'one'),
    svt(31, 100, 'one', { rarity: 4 }),
    // 重ねると単体で2位
    svt(1, 100, 'one'),
    // 特攻の相手にだけ全体で1位
    svt(2, 150, 'all', { specials: [{ target: '人属性', rates: [1.85, 1.85, 1.85, 1.85, 1.85] }] }),
    // 重ねても全体で5位
    svt(3, 100, 'all'),
    svt(4, 0, 'all', { support: [{ name: 'NP獲得量', values: [20, 25, 28, 29, 30] }] }),
    svt(5, 100, 'all'),
    svt(6, 100, 'all'),
    svt(8, 125, 'one', { className: 'berserker' }),
    svt(9, 0, 'all'),
  ]),
}

const bag = (id: number, name: string, ids: number[]): DashboardGacha => ({
  id,
  name: `福袋召喚2027(${name})`,
  banner: '',
  openedAt: NOW,
  closedAt: NOW + 86_400,
  pickupServants: ids.map((i) => ({
    id: i,
    name: `鯖${i}`,
    rarity: 5,
    face: `https://example.com/${i}.png`,
    className: i === 8 ? 'berserker' : 'saber',
  })),
})

const store = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value))
const stored = (key: string): unknown => JSON.parse(localStorage.getItem(key) ?? 'null')

/** 手持ちは 11〜23 の比較相手に、渡した分を足す */
const own = (extra: Record<number, number | null>) => {
  const levels: Record<number, number | null> = { 11: 1, 12: 1, 13: 1, 21: 1, 22: 1, 23: 1, ...extra }
  store(STORAGE_KEYS.MATERIAL, Object.fromEntries(Object.keys(levels).map((id) => [id, { disabled: false }])))
  store(
    STORAGE_KEYS.SERVANT_LEVELS,
    Object.fromEntries(
      Object.entries(levels)
        .filter(([, npLv]) => npLv !== null)
        .map(([id, npLv]) => [id, { npLv, lv: 50 }]),
    ),
  )
}
const OWNED = { 1: 1, 2: 1, 3: 1, 4: 2, 5: 5, 7: 1, 8: 1, 9: 1 }

const serve = (...bags: DashboardGacha[]) => {
  meta.value = { events: [], gachas: bags, updatedAt: NOW }
}
/** A: 上がる・特攻・上がらない / B: 補助・宝具5・未所持 / C: データなし・バーサーカー・伸びない補助 */
const serveAll = () => serve(bag(2, 'B', [4, 5, 6]), bag(1, 'A', [1, 2, 3]), bag(3, 'C', [7, 8, 9]))

const open = async () => {
  const view = render(<LuckyBagPicker />)
  await screen.findByRole('heading', { name: /重ねる価値がありそうな福袋/ })
  return view
}

const card = (name: string) => screen.getByRole('heading', { name }).closest('li') as HTMLElement
const names = (scope: HTMLElement) =>
  within(scope)
    .queryAllByRole('heading', { level: 4 })
    .map((h) => h.textContent)
const lists = () => screen.getAllByRole('list').filter((l) => l.className.includes('grid-cols'))
const shown = () => names(lists()[0])
const fold = () => document.querySelector('details')
const folded = () => (fold() ? names(fold() as HTMLElement) : [])
const row = (id: number) => screen.getByRole('button', { name: `鯖${id}（${id === 8 ? 'バーサーカー' : 'セイバー'}）がほしい` }).parentElement as HTMLElement
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const panel = () => screen.getByRole('region', { name: '手持ちの top3' })
const column = (role: string) => within(panel()).getByRole('heading', { name: role }).parentElement as HTMLElement
const topNames = (role: string) =>
  within(column(role))
    .queryAllByRole('listitem')
    .map((li) => li.textContent?.match(/鯖\d+/)?.[0])
const resort = () => screen.queryByRole('button', { name: '並べ直す' })

const fetchMock = vi.fn()
beforeEach(() => {
  localStorage.clear()
  store(STORAGE_KEYS.LUCKY_BAG_SORT_MODE, 'np')
  vi.setSystemTime(NOW * 1000)
  Element.prototype.scrollIntoView = vi.fn()
  fetchMock.mockReset().mockImplementation(async () => Response.json(DATA))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('宝具を重ねたい順: 読み込み', () => {
  it('読み込み中は一覧の代わりに骨組みを出す', () => {
    fetchMock.mockImplementation(() => new Promise(() => {}))
    serveAll()
    render(<LuckyBagPicker />)
    expect(screen.getByRole('status', { name: '読み込み中' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'A' })).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith('/api/servant-np')
  })

  it('未所持が多い順では宝具のデータを取りに行かない', () => {
    store(STORAGE_KEYS.LUCKY_BAG_SORT_MODE, 'unowned')
    serveAll()
    render(<LuckyBagPicker />)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: '手持ちの top3' })).toBeNull()
  })

  it('開いただけでは、比べ方も印も書かない', async () => {
    own(OWNED)
    serveAll()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await open()
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})

describe('宝具を重ねたい順: 判定の表示', () => {
  beforeEach(async () => {
    own(OWNED)
    serveAll()
    await open()
  })

  it('福袋には上がる騎数と特攻の数を出し、上がる騎も「ほしい」もいない福袋は折りたたむ', () => {
    expect(card('A')).toHaveTextContent('top3 が上がる 1 / 3騎')
    expect(card('A')).toHaveTextContent('特攻なら +1')
    expect(screen.getByRole('heading', { name: '重ねる価値がありそうな福袋 2種' })).toBeInTheDocument()
    expect(shown()).toEqual(['A', 'C'])
    expect(folded()).toEqual(['B'])
    expect(fold()).not.toHaveAttribute('open')
    expect(screen.queryByText(/当てはまる福袋はありません/)).toBeNull()
    expect(screen.getByText('top3 が上がる騎のいない福袋 1種')).toBeInTheDocument()
  })

  it('上がる: 役割と相手と順位', () => {
    expect(row(1)).toHaveTextContent('最終・単体 どのクラスの敵でも最高2位に')
    expect(row(1)).toHaveTextContent('宝具1→2')
    expect(row(1)).toHaveTextContent('Lv50（育成中）')
  })

  it('特攻の相手にだけ上がる', () => {
    expect(row(2)).toHaveTextContent('最終・全体 特攻の相手なら：人属性で1位')
  })

  it('上がらない: 順位と、上にいる手持ちの名前・クラス・宝具Lv', () => {
    expect(row(3)).toHaveTextContent('重ねても、最高で6位（最終・全体、相手は混成）。')
    expect(row(3)).toHaveTextContent('上：鯖11（セイバー・宝具1）、鯖12（セイバー・宝具1）、鯖13（セイバー・宝具1）')
  })

  it('補助・宝具5・未所持・データなし・伸びる効果の無い補助', () => {
    expect(row(4)).toHaveTextContent('補助の宝具。宝具1でも使えます。重ねると NP獲得量 25→28%')
    expect(row(5)).toHaveTextContent('宝具5。重ねても威力は上がりません。')
    expect(within(row(5)).queryByRole('button', { name: /重ねなくていい/ })).toBeNull()
    expect(row(6)).toHaveTextContent(/引いて宝具1でも、最高で\d+位（最終・全体、相手は混成）。上：鯖11/)
    expect(row(6)).not.toHaveTextContent('Infinity')
    expect(row(7)).toHaveTextContent('宝具のデータがまだありません。')
    expect(row(9)).toHaveTextContent('補助の宝具。宝具1でも使えます。')
    expect(row(9)).not.toHaveTextContent('重ねると')
  })

  it('別のタブで比べ方を変えたら、並べ直す', () => {
    act(() => {
      store(STORAGE_KEYS.LUCKY_BAG_NP_VIEW, { role: 'finalAll' })
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.LUCKY_BAG_NP_VIEW }))
    })
    expect(folded()).toEqual(['A', 'B', 'C'])
    expect(resort()).toBeNull()
    // 当てはまる福袋が無いときは、そう書いて折りたたみを開いておく
    expect(screen.getByText(/当てはまる福袋はありません/)).toBeInTheDocument()
    expect(fold()).toHaveAttribute('open')
  })

  it('手持ちの top3 は相手を選んで役割ごとに出し、上がる対象の数を添える', () => {
    expect(topNames('最終・単体')).toEqual(['鯖21', '鯖8', '鯖22'])
    expect(column('最終・単体')).toHaveTextContent('重ねると上がる対象：2騎')
    expect(column('道中・全体（威力の順）')).toHaveTextContent('手持ちにいません')
    expect(column('道中・単体（威力の順）')).toHaveTextContent('手持ちにいません')
    press('キャスターの敵')
    expect(screen.getByRole('button', { name: 'キャスターの敵' })).toHaveAttribute('aria-pressed', 'true')
    expect(topNames('最終・全体')).toEqual(['鯖11', '鯖12', '鯖13'])
  })

  it('天地人のボタンは既定が指定なし', () => {
    const picker = within(panel()).getByRole('group', { name: '最終の敵の天地人' })
    const pressed = () => within(picker).getByRole('button', { pressed: true }).textContent
    expect(pressed()).toBe('指定なし')
    press('地')
    expect(pressed()).toBe('地')
  })

  it('道中だけを表示しているときは、天地人の列を出さない', () => {
    press('道中・全体')
    expect(within(panel()).queryByRole('group', { name: '最終の敵の天地人' })).toBeNull()
    expect(panel()).not.toHaveTextContent('天地人')
  })

  it('役割を絞ると、その役割でない騎は数えず、福袋を並べ直して保存する', () => {
    press('最終・全体')
    expect(card('A')).toHaveTextContent('top3 が上がる 0 / 3騎')
    expect(shown()).toEqual([])
    expect(folded()).toEqual(['A', 'B', 'C'])
    expect(resort()).toBeNull()
    expect(within(panel()).queryByRole('heading', { name: '最終・単体' })).toBeNull()
    expect(stored(STORAGE_KEYS.LUCKY_BAG_NP_VIEW)).toEqual({ role: 'finalAll', berserker: true, unentered: 1 })
  })

  it('バーサーカーを比べないと、top3 から抜け、福袋のバーサーカーには外したことを出す', () => {
    fireEvent.click(screen.getByRole('checkbox', { name: 'バーサーカーも含めて比べる' }))
    expect(topNames('最終・単体')).toEqual(['鯖21', '鯖22', '鯖23'])
    expect(row(8)).toHaveTextContent('バーサーカーは、比べる対象から外しています。')
    expect(shown()).toEqual(['A'])
    expect(folded()).toEqual(['B', 'C'])
  })

  it('「重ねなくていい」は数を減らすだけで並びを変えず、並べ直すと折りたたみに入る', () => {
    press('鯖8（バーサーカー）は重ねなくていい')
    expect(card('C')).toHaveTextContent('top3 が上がる 0 / 3騎')
    expect(row(8)).toHaveTextContent('重ねなくていいにしたので、数えていません。')
    expect(column('最終・単体')).toHaveTextContent('重ねると上がる対象：1騎')
    expect(shown()).toEqual(['A', 'C'])
    expect(screen.getByText('並びが古くなりました')).toBeInTheDocument()
    press('並べ直す')
    expect(shown()).toEqual(['A'])
    expect(folded()).toEqual(['B', 'C'])
    expect(screen.getByRole('heading', { name: '重ねる価値がありそうな福袋 1種' })).toHaveFocus()
    expect(resort()).toBeNull()
  })

  it('「ほしい」を付けると「重ねなくていい」が外れる', () => {
    press('鯖1（セイバー）は重ねなくていい')
    press('鯖1（セイバー）がほしい')
    expect(screen.getByRole('button', { name: '鯖1（セイバー）は重ねなくていい' })).toHaveAttribute('aria-pressed', 'false')
    expect(stored(STORAGE_KEYS.LUCKY_BAG_NP_SKIP)).toEqual({})
    expect(card('A')).toHaveTextContent('top3 が上がる 1 / 3騎')
    press('鯖1（セイバー）は重ねなくていい')
    expect(screen.getByRole('button', { name: '鯖1（セイバー）がほしい' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('すべて外した後に「重ねなくていい」を付けると、その印を消す「元に戻す」は出さない', () => {
    press('鯖1（セイバー）がほしい')
    press('ほしいをすべて外す')
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'すべて外す' }))
    expect(screen.getByRole('button', { name: '元に戻す' })).toBeInTheDocument()
    press('鯖1（セイバー）は重ねなくていい')
    expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull()
    expect(stored(STORAGE_KEYS.LUCKY_BAG_NP_SKIP)).toEqual({ 1: true })
  })

  it('折りたたみの中で「ほしい」を付けても動かさず、並べ直すと一覧に出る', () => {
    press('鯖6（セイバー）がほしい')
    expect(folded()).toEqual(['B'])
    press('並べ直す')
    expect(shown()).toEqual(['B', 'A', 'C'])
    expect(fold()).toBeNull()
  })
})

describe('宝具を重ねたい順: 相手の天地人', () => {
  it('ボタンを押すと手持ちの top3 の並びが変わり、福袋の判定は変わらない', async () => {
    // 11（人）は 12 より少しだけ威力が高い。12 を天にすると、地の相手では 12 が上になる
    const sky = { ...DATA.servants[12], attribute: 'sky' }
    fetchMock.mockImplementation(async () =>
      Response.json({
        ...DATA,
        attributeAffinity: { human: { earth: 0.9 }, sky: { earth: 1.1 } },
        servants: { ...DATA.servants, 12: sky },
      }),
    )
    own(OWNED)
    serveAll()
    await open()
    expect(topNames('最終・全体')).toEqual(['鯖11', '鯖12', '鯖13'])
    const before = card('A').textContent
    press('地')
    expect(topNames('最終・全体')[0]).toBe('鯖12')
    expect(card('A').textContent).toBe(before)
    press('指定なし')
    expect(topNames('最終・全体')).toEqual(['鯖11', '鯖12', '鯖13'])
  })
})

describe('宝具を重ねたい順: 未所持の騎', () => {
  it('引いて top3 に入る文を出し、福袋の「top3 が上がる」数と折りたたみには入れない', async () => {
    const [, strong] = svt(6, 500, 'all')
    fetchMock.mockImplementation(async () => Response.json({ ...DATA, servants: { ...DATA.servants, 6: strong } }))
    own(OWNED)
    serveAll()
    await open()
    expect(row(6)).toHaveTextContent('引いて宝具1なら最終・全体')
    expect(row(6)).toHaveTextContent('1位に')
    expect(card('B')).toHaveTextContent('top3 が上がる 0 / 3騎')
    expect(folded()).toEqual(['B'])
    expect(column('最終・全体')).toHaveTextContent('重ねて上がる対象はいません')
  })
})

describe('宝具を重ねたい順: 周回クエストの件数', () => {
  const dragon = { hp: 1, className: 'rider', attribute: 'earth', traits: [2002] }
  const QUESTS = { version: QUEST_WAVES_VERSION, quests: [{ id: 1, name: '', group: '', waves: [[dragon]] }] }
  // 未所持の竜殺し。引いても top3 には入らないが、竜のクエストでは1位になる
  const [, hunter] = svt(6, 70, 'one', { versus: { np: [{ trait: '2002', rates: [2, 2, 2, 2, 2] }], skill: [] } })
  const np = { ...DATA, version: SERVANT_NP_VERSION, servants: { ...DATA.servants, 6: hunter } }
  const openWith = async (data: unknown, quests: () => Promise<Response>) => {
    fetchMock.mockImplementation((url: string) => (url === '/api/quest-waves' ? quests() : Promise.resolve(Response.json(data))))
    own(OWNED)
    serveAll()
    await open()
  }

  it('騎ごとの件数、福袋の1騎あたりの平均、数えたクエストの説明を出す', async () => {
    await openWith(np, async () => Response.json(QUESTS))
    expect(row(1)).toHaveTextContent('上がる周回クエスト 1 / 1件 90++ 1件')
    expect(row(3)).toHaveTextContent('上がる周回クエスト 0 / 1件')
    expect(row(3)).not.toHaveTextContent('90++')
    expect(row(5)).not.toHaveTextContent('周回クエスト')
    expect(card('A')).toHaveTextContent('上がる周回クエスト 1騎平均 0.3 / 1件')
    expect(screen.getByText(/周回クエストは、直近1年に始まったイベント/)).toBeInTheDocument()
    expect(screen.getByText(/敵の HP に届くかは見ていません/)).toBeInTheDocument()
  })

  it.each([
    ['今の版', SERVANT_NP_VERSION, 0],
    ['古い版', SERVANT_NP_VERSION - 1, 1],
  ])('宝具のデータが%sのとき、順位が前の前提のままかを正しく書く', async (_, version, notes) => {
    await openWith({ ...np, version }, async () => Response.json(QUESTS))
    expect(screen.queryAllByText(/いまの順位は、前の前提で計算したもの/)).toHaveLength(notes)
  })

  it('騎ごとの件数は、クエストの種類ごとに分けて出す', async () => {
    const of = (id: number, group: string) => ({ id, name: '', group, waves: [[{ ...dragon, traits: [2002, id] }]] })
    const quests = [of(1, 'オーディール・コール'), of(2, '冠位研鑽戦'), of(3, '夏のイベント')]
    await openWith(np, async () => Response.json({ version: QUEST_WAVES_VERSION, quests }))
    expect(row(1)).toHaveTextContent('上がる周回クエスト 3 / 3件 90++ 1件、冠位研鑽戦 1件、オーディール・コール 1件')
  })

  it('top3 が上がる騎がいなくても、上がる周回クエストがある福袋は折りたたまない', async () => {
    await openWith(np, async () => Response.json(QUESTS))
    expect(row(6)).toHaveTextContent('上がる周回クエスト 1 / 1件 90++ 1件')
    expect(card('B')).toHaveTextContent('top3 が上がる 0 / 3騎')
    expect(shown()).toContain('B')
    expect(fold()).toBeNull()
  })

  it.each<[string, unknown, () => Promise<Response>]>([
    ['敵のデータがまだ無い', np, async () => new Response(null, { status: 503 })],
    ['敵のデータを取れない', np, () => Promise.reject(new Error('offline'))],
    ['敵のデータが空', np, async () => Response.json({ ...QUESTS, quests: [] })],
    ['敵のデータが古い版', np, async () => Response.json({ ...QUESTS, version: QUEST_WAVES_VERSION - 1 })],
    ['宝具のデータが古い版', { ...np, version: 2 }, async () => Response.json(QUESTS)],
  ])('%sときは、件数を出さずに今までどおり並べる', async (_, data, quests) => {
    await openWith(data, quests)
    expect(screen.queryByText(/周回クエスト/)).toBeNull()
    expect(shown()).toEqual(['A', 'C'])
    expect(folded()).toEqual(['B'])
  })
})

describe('宝具を重ねたい順: 道中', () => {
  it('宝具1でも使えることと、味方への効果を添える', async () => {
    const [, buffer] = svt(3, 100, 'all', { party: { boost: 1.3, charge: 20, card: 'arts' } })
    const [, fixed] = svt(9, 0, 'all', { support: [{ name: 'Arts強化', values: [30, 30, 30, 30, 30] }] })
    fetchMock.mockImplementation(async () => Response.json({ ...DATA, servants: { ...DATA.servants, 3: buffer, 9: fixed } }))
    own(OWNED)
    serveAll()
    await open()
    expect(row(3)).toHaveTextContent('道中なら宝具1でも可：味方のArts宝具 約+30%、味方のNP +20%')
    // 宝具Lv で値が変わらない効果は「重ねると」に出さない
    expect(row(9)).not.toHaveTextContent('重ねると')
  })
})

describe('宝具を重ねたい順: 宝具Lv が未入力', () => {
  const toggle = () => screen.queryByRole('button', { name: '宝具5とみなす' })

  it('未入力の★4以下がいなければ、切り替えを出さない', async () => {
    own({ 1: null })
    serveAll()
    await open()
    expect(toggle()).toBeNull()
    expect(row(1)).toHaveTextContent('宝具Lv が未入力なので、宝具1として計算しています。')
    expect(screen.getByText('宝具Lv が未入力の所持サーヴァントは、宝具1とみなしています。')).toBeInTheDocument()
  })

  it('福袋の対象でない★5が未入力でも、比べる相手になるので注意を出す', async () => {
    own({ 1: 1, 21: null })
    serveAll()
    await open()
    expect(screen.getByText('宝具Lv が未入力の所持サーヴァントは、宝具1とみなしています。')).toBeInTheDocument()
  })

  it('宝具5とみなすと、その★4以下は宝具5の威力で比べ、宝具Lv は書き換えない', async () => {
    own({ 31: null })
    serveAll()
    await open()
    const before = localStorage.getItem(STORAGE_KEYS.SERVANT_LEVELS)
    expect(topNames('最終・単体')).toEqual(['鯖21', '鯖22', '鯖23'])
    fireEvent.click(toggle() as HTMLElement)
    expect(topNames('最終・単体')).toEqual(['鯖31', '鯖21', '鯖22'])
    expect(column('最終・単体')).toHaveTextContent('鯖31 セイバー・宝具Lv未入力')
    expect(screen.getByText('宝具Lv が未入力の★5は宝具1、★4以下は宝具5とみなしています。')).toBeInTheDocument()
    expect(localStorage.getItem(STORAGE_KEYS.SERVANT_LEVELS)).toBe(before)
  })
})
