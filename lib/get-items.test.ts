import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchJsonWithCache } from './cache'
import { getItems, getItemsWithExchangeTickets } from './get-items'

vi.mock('./cache', () => ({ fetchJsonWithCache: vi.fn() }))

const sec = (s: string) => Date.parse(`${s}+09:00`) / 1000
const itemSelects = [{ requireNum: 1, gifts: [{ type: 'item', objectId: 6501, num: 1 }] }]
const niceItems = [
  { id: 6502, name: '素材B', icon: 'b', priority: 201, type: 'skillLvUp', background: 'silver', detail: '説明' },
  { id: 6501, name: '素材A', icon: 'a', priority: 200, type: 'skillLvUp', background: 'bronze', detail: '説明' },
  { id: 10115, name: '12月交換券(2026)', icon: 't', type: 'itemSelect', endedAt: sec('2027-03-31T23:59:59'), itemSelects },
  { id: 10116, name: '1月交換券(2027)', icon: 't', type: 'itemSelect', endedAt: sec('2027-04-30T23:59:59'), itemSelects },
]

describe('getItems / getItemsWithExchangeTickets', () => {
  beforeEach(() => {
    vi.mocked(fetchJsonWithCache).mockReset().mockResolvedValue(niceItems)
  })

  it('getItems は素材だけを優先順に返す', async () => {
    expect(await getItems()).toEqual([
      { id: 6501, name: '素材A', icon: 'a', priority: 200, type: 'skillLvUp', background: 'bronze', largeCategory: '強化素材', category: '銅素材' },
      { id: 6502, name: '素材B', icon: 'b', priority: 201, type: 'skillLvUp', background: 'silver', largeCategory: '強化素材', category: '銀素材' },
    ])
  })

  it('1回の取得で、getItems と同じ素材と、公開済みの券だけを返す', async () => {
    const result = await getItemsWithExchangeTickets('ja', new Date('2026-12-31T12:00:00+09:00'))
    expect(fetchJsonWithCache).toHaveBeenCalledTimes(1)
    expect(result.items).toEqual(await getItems())
    expect(result.tickets.map(({ name }) => name)).toEqual(['12月交換券(2026)'])
    expect(JSON.stringify(result)).not.toContain('1月交換券(2027)')
  })
})
