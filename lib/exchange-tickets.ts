import type { Item } from '../interfaces/atlas-academy'
import { compactSelectItems } from './refresh-event-data-compact'

/** 選択式の交換券。1枚で itemIds の中から1種類を1個もらえる。 */
export type ExchangeTicket = {
  /** Atlas のアイテム ID。所持数 posession のキーにもなる。 */
  id: string
  name: string
  icon: string
  /** 使える期限（Unix 秒）。 */
  endedAt: number
  /** 選べる素材の Atlas ID。 */
  itemIds: string[]
}

const MONTHLY_NAME = /^(\d{1,2})月交換券\((\d{4})\)$/
/** 月ごとの券に入っている仮の開始日時（2015-10-01 0:00 JST）。これ以前は本当の開始日時ではない。 */
const PLACEHOLDER_STARTED_AT = Date.parse('2015-10-01T00:00:00+09:00') / 1000

/** 券を出してよくなる日時（Unix 秒）。公開日が分からない券は undefined。 */
const getReleasedAt = ({ name, startedAt }: Item): number | undefined => {
  const monthly = MONTHLY_NAME.exec(name)
  if (monthly) {
    const [, month, year] = monthly
    return Date.parse(`${year}-${month.padStart(2, '0')}-01T00:00:00+09:00`) / 1000
  }
  return startedAt !== undefined && startedAt > PLACEHOLDER_STARTED_AT ? startedAt : undefined
}

/**
 * 今使える交換券を、期限の近い順に返す。
 * 元データには公開前の券も載るので、画面へ渡す前にサーバー側で必ずこれを通す。
 */
export const getUsableExchangeTickets = (items: Item[], now: Date): ExchangeTicket[] => {
  const nowSec = now.getTime() / 1000
  const itemMap = new Map(items.map((item) => [item.id, item]))
  return items
    .flatMap((item) => {
      if (item.type !== 'itemSelect' || item.endedAt === undefined || item.endedAt < nowSec) return []
      const releasedAt = getReleasedAt(item)
      // 月が 13 などで読めないと NaN になり、比較は偽になる（出さない側に倒す）
      const isReleased = releasedAt !== undefined && releasedAt <= nowSec
      if (!isReleased) return []
      // shortcut: 1枚で2個以上もらえる選択肢は落とす（2026-12-31 時点の全556件が1個）。出てきたら個数を配分と所持数の加算に掛ける
      const itemIds = compactSelectItems([item.id], itemMap)
        .flatMap(({ options }) => options)
        .filter(({ num }) => num === 1)
        .map(({ itemId }) => String(itemId))
      if (itemIds.length === 0) return []
      return [{ id: String(item.id), name: item.name, icon: item.icon, endedAt: item.endedAt, itemIds }]
    })
    .sort((a, b) => a.endedAt - b.endedAt)
}
