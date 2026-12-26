// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { EventLapEfficiency } from './EventLapEfficiency'
import type { LapSupply } from '../../lib/event-plan'

vi.mock('react-i18next', async () => (await import('./events-i18n-test-utils')).eventsTranslationMock())

const dropsState = vi.hoisted(() => ({ loading: false }))

// 素材 g(6501)・s(6502) とも 研鑽Ⅴ の 0.075/AP が最良。目標 100・所持 0 の素材の重みは、既定の周回目的で 1 + 在庫基準/(所持+在庫基準) = 2。
vi.mock('../../hooks/use-drops', () => {
  const quest = (id: string, area: string, name: string, ap: number) => ({ id, area, name, section: 'x', ap })
  const rate = (quest_id: string, item_id: string, drop_rate: number) => ({ quest_id, item_id, drop_rate })
  const drops = {
    items: [
      { id: 'g', name: '金素材', category: '金素材', largeCategory: '強化素材', shortName: 'g', atlasId: 6501 },
      { id: 's', name: '銀素材', category: '銀素材', largeCategory: '強化素材', shortName: 's', atlasId: 6502 },
    ],
    quests: [
      quest('q1', '1章', 'ワン', 20),
      quest('q2', '1章', 'ツー', 40),
      quest('q3', '1章', 'スリー', 40),
      quest('q4', '1章', 'フォー', 40),
      quest('qpod', 'オーディール・コール', 'ポッド戦', 40),
      quest('qk7', '冠位研鑽戦', '研鑽Ⅶ', 40),
      quest('qk5', '冠位研鑽戦', '研鑽Ⅴ', 40),
    ],
    drop_rates: [
      rate('q1', 'g', 1),
      rate('q2', 's', 1),
      rate('q3', 'g', 0.9),
      rate('q4', 'g', 0.5),
      rate('qpod', 'g', 2),
      rate('qpod', 's', 2),
      rate('qk7', 'g', 1),
      rate('qk5', 'g', 3),
      rate('qk5', 's', 3),
    ],
    campaigns: [],
  }
  return { useDrops: () => ({ ...drops, isLoading: dropsState.loading }) }
})

// 1周 AP10 で g も s も 0.75 落とす → 最良と同じ効率（相対 1 + 1）。
const supply: LapSupply = { ap: 10, perRun: new Map([[6501, 0.75], [6502, 0.75]]) }

/** クエストの行のリンク（説明文の「クエスト効率を開く」は除く）。 */
const questLinks = () => screen.getAllByRole('link').filter((a) => a.getAttribute('href') !== '/quests')

const scoreOf = (label: string) => {
  const row = screen.getByText(label).closest('.u-fgo-card') as HTMLElement
  return within(row).getByText(/^\d+\.\d{2}$/).textContent
}

describe('箱計画の周回の効率', () => {
  beforeEach(() => {
    localStorage.clear()
    dropsState.loading = false
    // 不足: g と s の目標が 100、所持なし。
    localStorage.setItem('items', JSON.stringify({ g: '100', s: '100' }))
  })
  afterEach(() => localStorage.clear())

  it('箱の周回1周の点を、通常ドロップと箱の中身を足した供給から採点して出す', () => {
    render(<EventLapEfficiency supply={supply} />)

    // 相対 1 + 1 を重み 2 で足して 4。
    expect(scoreOf('箱の周回（1周）')).toBe('4.00')
  })

  it('他のクエスト上位3件はポッドを使うクエストを除き、点の高い順に並ぶ', () => {
    render(<EventLapEfficiency supply={supply} />)

    const links = questLinks().map((a) => [a.getAttribute('href'), a.textContent])
    // 説明文はページ名で呼び、URL の断片を出さない。
    expect(screen.getByRole('link', { name: 'クエスト効率を開く' })).toHaveAttribute('href', '/quests')
    expect(screen.queryByText(/\/quests/)).not.toBeInTheDocument()
    // ポッド戦は点が最高だが上位3件に入らない（別枠）。4位のフォーは出ない。
    expect(links.slice(0, 3).map(([href]) => href)).toEqual(['/quests/q1', '/quests/q2', '/quests/q3'])
    expect(screen.queryByText('フォー')).not.toBeInTheDocument()
    // /quests と同じ式の点: ワン (0.05/0.075)×2、ツー (0.025/0.075)×2、スリー (0.0225/0.075)×2。
    expect(links.slice(0, 3).map(([, text]) => text)).toEqual([
      expect.stringContaining('1.33'),
      expect.stringContaining('0.67'),
      expect.stringContaining('0.60'),
    ])
  })

  it('ポッドを使うクエストは別枠で最高点の1件（オーディール・コールも候補）、研鑽戦の低段位（Ⅵ以下）は既定で隠す', () => {
    render(<EventLapEfficiency supply={supply} />)

    // 点は 研鑽Ⅴ(隠す) > ポッド戦(オーディール・コール) > 研鑽Ⅶ。
    const links = questLinks()
    expect(links).toHaveLength(4)
    expect(links[3]).toHaveAttribute('href', '/quests/qpod')
    expect(screen.getByText('ストームポッドを使うクエストの最上位')).toBeInTheDocument()
    expect(screen.queryByText('研鑽Ⅴ')).not.toBeInTheDocument()
    expect(screen.queryByText('研鑽Ⅶ')).not.toBeInTheDocument()
  })

  it('点の付く素材が1つも無いとき（目標も所持数も無い）は、0.00 を並べず入力先を案内する', () => {
    localStorage.setItem('items', '{}')
    render(<EventLapEfficiency supply={supply} />)

    expect(screen.getByText(/点の付く素材がありません/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '育成の目標を決める' })).toHaveAttribute('href', '/material')
    expect(screen.getByRole('link', { name: '所持数を入れる' })).toHaveAttribute('href', '/quests')
    expect(screen.queryByText('箱の周回（1周）')).not.toBeInTheDocument()
    expect(screen.queryByText('該当するクエストがありません')).not.toBeInTheDocument()
    expect(screen.queryByText('NaN')).not.toBeInTheDocument()
  })

  it('周回計画が無い（供給が null）が他のクエストに点が付くときは、箱の周回を 0.00 と出す', () => {
    render(<EventLapEfficiency supply={null} />)

    expect(scoreOf('箱の周回（1周）')).toBe('0.00')
  })

  it('ドロップデータの読み込み中は節を出さない', () => {
    dropsState.loading = true
    const { container } = render(<EventLapEfficiency supply={supply} />)

    expect(container).toBeEmptyDOMElement()
  })
})
