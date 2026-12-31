import { describe, expect, it } from 'vitest'
import type { Item } from '../interfaces/atlas-academy'
import { getUsableExchangeTickets } from './exchange-tickets'

const jst = (s: string) => new Date(`${s}+09:00`)
const sec = (s: string) => jst(s).getTime() / 1000

const base: Omit<Item, 'id' | 'name' | 'type'> = {
  uses: 'skill',
  detail: '',
  icon: 'https://example.com/ticket.png',
  background: 'gold',
  priority: 0,
  dropPriority: 0,
}

const ticket = (id: number, name: string, endedAt: string, overrides: Partial<Item> = {}): Item => ({
  ...base,
  id,
  name,
  type: 'itemSelect',
  startedAt: sec('2015-10-01T00:00:00'),
  endedAt: sec(endedAt),
  itemSelects: [{ requireNum: 1, gifts: [{ type: 'item', objectId: 6501, num: 1 }] }],
  ...overrides,
})

const material: Item = { ...base, id: 6501, name: '素材', type: 'skillLvUp' }
const names = (items: Item[], now: string) => getUsableExchangeTickets(items, jst(now)).map(({ name }) => name)

describe('getUsableExchangeTickets', () => {
  it('来月の券は、その月の1日 0:00（日本時間）になるまで出さない', () => {
    const items = [ticket(10116, '1月交換券(2027)', '2027-04-30T23:59:59')]
    expect(names(items, '2026-12-31T23:59:59')).toEqual([])
    expect(names(items, '2027-01-01T00:00:00')).toEqual(['1月交換券(2027)'])
  })

  it('先月までの券を期限まで残し、期限の近い順に並べる', () => {
    const items = [
      ticket(10115, '12月交換券(2026)', '2027-03-31T23:59:59'),
      ticket(10112, '9月交換券(2026)', '2026-12-31T23:59:59'),
      ticket(10113, '10月交換券(2026)', '2027-01-31T23:59:59'),
    ]
    expect(names(items, '2026-12-31T23:59:59')).toEqual(['9月交換券(2026)', '10月交換券(2026)', '12月交換券(2026)'])
    expect(names(items, '2027-01-01T00:00:00')).toEqual(['10月交換券(2026)', '12月交換券(2026)'])
  })

  it('イベントの券は、データの開始日時から出す', () => {
    const items = [
      ticket(94165406, 'クリスマス2026交換券', '2027-01-07T12:59:59', { startedAt: sec('2026-12-17T18:00:00') }),
    ]
    expect(names(items, '2026-12-17T17:59:59')).toEqual([])
    expect(names(items, '2026-12-17T18:00:00')).toEqual(['クリスマス2026交換券'])
  })

  it('公開日が分からない券は出さない', () => {
    const end = '2027-03-31T23:59:59'
    const items = [
      ticket(1, '特別交換券', end),
      ticket(2, '特別交換券', end, { startedAt: sec('2015-09-01T00:00:00') }),
      ticket(3, '特別交換券', end, { startedAt: undefined }),
      ticket(4, '13月交換券(2026)', end),
    ]
    expect(names(items, '2026-12-31T00:00:00')).toEqual([])
  })

  it('選べる素材だけを ID で返し、選択肢の無い券と交換券でないアイテムは出さない', () => {
    const end = '2027-03-31T23:59:59'
    const items = [
      material,
      ticket(1, '10月交換券(2026)', end, {
        itemSelects: [
          { requireNum: 1, gifts: [{ type: 'item', objectId: 6501, num: 1 }] },
          { requireNum: 2, gifts: [{ type: 'item', objectId: 6502, num: 1 }] },
          { requireNum: 1, gifts: [{ type: 'item', objectId: 6503, num: 3 }] },
        ],
      }),
      ticket(2, '11月交換券(2026)', end, { itemSelects: [] }),
      ticket(3, '12月交換券(2026)', end, { itemSelects: undefined }),
    ]
    expect(getUsableExchangeTickets(items, jst('2026-12-31T00:00:00'))).toEqual([
      { id: '1', name: '10月交換券(2026)', icon: base.icon, endedAt: sec(end), itemIds: ['6501'] },
    ])
  })
})
