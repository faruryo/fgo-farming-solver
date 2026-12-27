// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClassScoreIndex } from './index'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { getClassBoardData } from '../../lib/class-score/board-loader'
import { getPlayableSquareIds } from '../../lib/class-score/route-actions'
import { sumClassScoreMaterials } from '../../lib/class-score/sum'
import { DEFAULT_CLASS_SCORE_STATE, type ClassScoreState } from '../../lib/class-score/types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string, vars?: Record<string, string | number>) => {
      const values = new Map(Object.entries(vars ?? {}))
      return (fallback ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values.get(name) ?? ''))
    },
  }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock('next/image', () => ({
  default: (props: { alt?: string; src?: string }) => (
    <span role="img" aria-label={props.alt} data-src={props.src} />
  ),
}))

const catalogMock = vi.hoisted(() => ({
  current: { catalog: null, failed: true } as {
    catalog: { items: { id: number; name: string; icon: string }[] } | null
    failed: boolean
  },
}))
vi.mock('../../hooks/use-material-catalog', () => ({
  useMaterialCatalog: () => catalogMock.current,
}))

const CATALOG_FAILED = { catalog: null, failed: true }
const CATALOG_LOADED = {
  catalog: {
    items: [
      { id: 1, name: 'QP', icon: '5' },
      { id: 50, name: '星光の砂', icon: '50' },
      { id: 51, name: '新星のトーチ', icon: '51' },
      { id: 52, name: '明星のトーチ', icon: '52' },
      { id: 53, name: '極星のトーチ', icon: '53' },
      ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: 7100 + n, name: `モニュメント${n}`, icon: `${7100 + n}` })),
      { id: 7001, name: 'セイバーピース', icon: '7001' },
      { id: 6503, name: '英雄の証', icon: '6503' },
    ],
  },
  failed: false,
}

const saberPlayables = getPlayableSquareIds(getClassBoardData('saber'))
const archerPlayables = getPlayableSquareIds(getClassBoardData('archer'))

const saveState = (state: ClassScoreState) =>
  localStorage.setItem(STORAGE_KEYS.CLASS_SCORE, JSON.stringify(state))

const readState = (): ClassScoreState =>
  JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASS_SCORE) ?? 'null') as ClassScoreState

const partialSaber = (): ClassScoreState => ({
  // 変更前の端末で部分目標を作ると none が保存されていた
  classes: { ...DEFAULT_CLASS_SCORE_STATE.classes, saber: 'none' },
  boards: { saber: { unlockedSquareIds: [saberPlayables[0]], targetSquareIds: saberPlayables.slice(0, 4) } },
})

const getCard = (heading: string): HTMLElement => {
  const h = screen.getByRole('heading', { name: heading })
  const card = h.closest('.rounded-xl')
  if (!(card instanceof HTMLElement)) throw new Error('card not found')
  return card
}

const getStatusButton = (card: HTMLElement): HTMLElement =>
  within(card).getAllByRole('button').find((b) => b.hasAttribute('aria-expanded')) as HTMLElement

const getSummary = (): HTMLElement => {
  const summary = screen.getByRole('heading', { name: '目標集計サマリー' }).closest('.rounded-xl')
  if (!(summary instanceof HTMLElement)) throw new Error('summary not found')
  return summary
}

const TILE_IDS = ['1', '50', '51', '52', '53']

const tileIdsIn = (el: HTMLElement): (string | undefined)[] =>
  within(el).getAllByTestId(/^item-tile-/).map((tile) => tile.dataset.testid?.replace('item-tile-', ''))

const flexGrowOf = (card: HTMLElement, key: string): number =>
  Number(within(card).getByTestId(`progress-${key}`).style.flexGrow)

describe('ClassScoreIndex', () => {
  beforeEach(() => {
    localStorage.clear()
    catalogMock.current = CATALOG_LOADED
  })

  it('集計とカードの素材をアイテム画像と数で出し、モニュメントは種類ごとにカードだけに出す', () => {
    const state: ClassScoreState = {
      classes: { ...DEFAULT_CLASS_SCORE_STATE.classes, extra1: 'target' },
    }
    saveState(state)
    render(<ClassScoreIndex />)
    const totals = sumClassScoreMaterials(state)
    const monumentIds = Object.keys(totals).filter((id) => /^71\d\d$/.test(id)).sort()
    expect(monumentIds.length).toBeGreaterThan(1)

    const summary = getSummary()
    const card = getCard('エクストラⅠ')
    expect(tileIdsIn(summary)).toEqual(TILE_IDS)
    expect(tileIdsIn(card)).toEqual([...TILE_IDS, ...monumentIds])

    expect(within(within(summary).getByTestId('item-tile-1')).getByRole('img', { name: 'QP' }).dataset.src)
      .toMatch(/\/Items\/5\.png$/)
    for (const [el, ids] of [[summary, TILE_IDS], [card, [...TILE_IDS, ...monumentIds]]] as const) {
      for (const id of ids) {
        const tile = within(el).getByTestId(`item-tile-${id}`)
        expect(within(tile).getByRole('img').getAttribute('aria-label')).not.toBe('')
        const amount = Number(Reflect.get(totals, id))
        expect(tile.textContent).toBe(
          id === '1' ? `${(amount / 100000000).toFixed(2)}億` : amount.toLocaleString(),
        )
      }
    }
  })

  it('画像の情報を取れないときは、集計とカードのタイルに名前を出し、3種のトーチを見分けられる', () => {
    catalogMock.current = CATALOG_FAILED
    saveState({ classes: { ...DEFAULT_CLASS_SCORE_STATE.classes, saber: 'target' } })
    render(<ClassScoreIndex />)

    for (const el of [getSummary(), getCard('セイバー')]) {
      for (const [id, name] of [
        ['1', 'QP'],
        ['50', '星光の砂'],
        ['51', '新星のトーチ'],
        ['52', '明星のトーチ'],
        ['53', '極星のトーチ'],
      ]) {
        const tile = within(el).getByTestId(`item-tile-${id}`)
        expect(within(tile).getByText(name)).toBeInTheDocument()
        expect(within(tile).queryByRole('img')).not.toBeInTheDocument()
      }
    }
    expect(within(getSummary()).getByTestId('item-tile-1').textContent).toBe('QP3.17億')
    expect(within(getCard('セイバー')).getByText('セイバーモニュメント')).toBeInTheDocument()
  })

  it('必要素材の内訳の各行に、アイテム画像と名前と数を出す', async () => {
    const user = userEvent.setup()
    render(<ClassScoreIndex />)
    const saber = getCard('セイバー')
    await user.click(within(saber).getByRole('button', { name: '必要素材の内訳を見る' }))

    for (const [id, name] of [['6503', '英雄の証'], ['7001', 'セイバーピース'], ['7101', 'セイバーモニュメント']]) {
      const row = within(saber).getByTestId(`item-row-${id}`)
      expect(within(row).getByRole('img', { name }).dataset.src).toContain(`/Items/${id}.png`)
      expect(within(row).getByText(name)).toBeInTheDocument()
      expect(within(row).getByText(/^×[\d,]+$/)).toBeInTheDocument()
    }
  })

  it('状態の帯を解放済・目標・残りのマス数の比で塗り、状態のボタンの名前に内訳を含める', () => {
    saveState({
      classes: DEFAULT_CLASS_SCORE_STATE.classes,
      boards: {
        saber: {
          unlockedSquareIds: saberPlayables.slice(0, 10),
          targetSquareIds: saberPlayables.slice(0, 30),
        },
      },
    })
    render(<ClassScoreIndex />)
    const saber = getCard('セイバー')
    const remaining = saberPlayables.length - 30

    expect(flexGrowOf(saber, 'unlocked')).toBe(10)
    expect(flexGrowOf(saber, 'target')).toBe(20)
    expect(flexGrowOf(saber, 'remaining')).toBe(remaining)
    expect(within(saber).getByTestId('progress-target').closest('[aria-hidden="true"]')).not.toBeNull()
    for (const label of ['20マス目標', '解放済 10', '目標 20', `残り ${remaining}`]) {
      expect(getStatusButton(saber)).toHaveAccessibleName(expect.stringContaining(label))
    }
  })

  it('部分目標のクラスを目標に数え、カードに「n マス目標」とマス数を出す', async () => {
    saveState(partialSaber())
    render(<ClassScoreIndex />)

    const summaryCount = await screen.findByText((_, el) =>
      el?.tagName === 'SPAN' && /^目標:\s*1\s*\/\s*9$/.test(el.textContent ?? ''),
    )
    expect(summaryCount).toBeInTheDocument()
    expect(tileIdsIn(getSummary())).toEqual(TILE_IDS)

    const saber = getCard('セイバー')
    expect(within(saber).getByText('3マス目標')).toBeInTheDocument()
    expect(within(saber).queryByText('未設定')).not.toBeInTheDocument()
    for (const label of ['解放済 1', '目標 3', `残り ${saberPlayables.length - 4}`]) {
      expect(within(saber).getByText(label)).toBeInTheDocument()
    }
  })

  it('目標のカードは目標ぶん、未設定のカードは全マス解放ぶんを見出し付きで出し、目標のカードの合計がサマリーと一致する', async () => {
    const state: ClassScoreState = {
      classes: { ...DEFAULT_CLASS_SCORE_STATE.classes, berserker: 'target' },
      boards: {
        saber: { unlockedSquareIds: [], targetSquareIds: saberPlayables.slice(0, 6) },
        lancer: { unlockedSquareIds: [], targetSquareIds: [] },
      },
    }
    saveState(state)
    render(<ClassScoreIndex />)

    const saber = getCard('セイバー')
    await within(saber).findByText('目標ぶんに必要')
    const saberQp = Number(within(saber).getByTestId('class-card-qp').dataset.value)
    expect(saberQp).toBeGreaterThan(0)
    expect(saberQp).toBeLessThan(317_000_000)

    const archer = getCard('アーチャー')
    expect(within(archer).getByText('全マス解放に必要')).toBeInTheDocument()
    expect(within(archer).queryByText('目標ぶんに必要')).not.toBeInTheDocument()
    expect(Number(within(archer).getByTestId('class-card-qp').dataset.value)).toBe(317_000_000)

    const targetCardsQp = ['セイバー', 'バーサーカー']
      .map((name) => Number(within(getCard(name)).getByTestId('class-card-qp').dataset.value))
      .reduce((a, b) => a + b, 0)
    expect(targetCardsQp).toBe(sumClassScoreMaterials(state)['1'])
  })

  it('状態の表示を押す前は操作を出さず、押すとクラス全体への3つの操作を出し、もう一度押すと閉じる。盤面マップへのリンクは常に出す', async () => {
    const user = userEvent.setup()
    render(<ClassScoreIndex />)
    const archer = getCard('アーチャー')

    expect(within(archer).getByRole('link', { name: '盤面マップで個別指定' })).toBeInTheDocument()
    expect(within(archer).queryByRole('button', { name: /全マスを目標に/ })).not.toBeInTheDocument()
    expect(within(archer).queryByRole('button', { name: /全マスを解放済に/ })).not.toBeInTheDocument()
    expect(within(archer).queryByRole('button', { name: /すべて外す/ })).not.toBeInTheDocument()

    await user.click(getStatusButton(archer))
    expect(within(archer).getByRole('button', { name: /全マスを目標に/ })).toBeInTheDocument()
    expect(within(archer).getByRole('button', { name: /全マスを解放済に/ })).toBeInTheDocument()
    expect(within(archer).getByRole('button', { name: /すべて外す/ })).toBeInTheDocument()
    expect(within(archer).getByRole('link', { name: '盤面マップで個別指定' })).toBeInTheDocument()

    await user.click(getStatusButton(archer))
    expect(within(archer).queryByRole('group', { name: 'クラス全体への操作' })).not.toBeInTheDocument()
    expect(within(archer).getByRole('link', { name: '盤面マップで個別指定' })).toBeInTheDocument()
  })

  it('「全マスを目標に」「全マスを解放済に」「すべて外す」がクラス全体に効く', async () => {
    const user = userEvent.setup()
    render(<ClassScoreIndex />)
    const archer = getCard('アーチャー')

    await user.click(getStatusButton(archer))
    await user.click(within(archer).getByRole('button', { name: /全マスを目標に/ }))
    expect(readState().classes.archer).toBe('target')
    expect(readState().boards?.archer?.targetSquareIds).toHaveLength(archerPlayables.length)
    expect(within(archer).getByText('全マス目標')).toBeInTheDocument()
    expect(within(archer).queryByRole('button', { name: /すべて外す/ })).not.toBeInTheDocument()

    await user.click(getStatusButton(archer))
    await user.click(within(archer).getByRole('button', { name: /全マスを解放済に/ }))
    expect(readState().classes.archer).toBe('completed')
    expect(readState().boards?.archer?.unlockedSquareIds).toHaveLength(archerPlayables.length)
    expect(within(archer).getByText('解放済')).toBeInTheDocument()

    await user.click(getStatusButton(archer))
    await user.click(within(archer).getByRole('button', { name: /すべて外す/ }))
    expect(readState().classes.archer).toBe('none')
    expect(readState().boards?.archer).toBeUndefined()
    expect(within(archer).getByText('未設定')).toBeInTheDocument()
  })
})
