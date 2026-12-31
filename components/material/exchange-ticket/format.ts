import type { ExchangeTicket } from '../../../lib/exchange-tickets'

// 端末のタイムゾーンに関わらず、ゲームの期限と同じ日本時間で出す
const DUE_FORMAT = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
})

const SOON_MS = 7 * 24 * 60 * 60 * 1000

/** 期限の「月/日」。withTime なら時刻も付ける（23:59 はその日いっぱいなので省く）。 */
export const formatDue = (endedAt: number, withTime: boolean) => {
  const parts = Object.fromEntries(DUE_FORMAT.formatToParts(endedAt * 1000).map((p) => [p.type, p.value]))
  const date = `${parts.month}/${parts.day}`
  const time = `${parts.hour}:${parts.minute}`
  return withTime && time !== '23:59' ? `${date} ${time}` : date
}

export const isDueSoon = (ticket: ExchangeTicket, now: number) => ticket.endedAt * 1000 - now <= SOON_MS

export const shortTicketName = (name: string) => name.replace('交換券', '')

export const countOf = (possession: Record<string, number | undefined>, id: string): number | undefined =>
  Reflect.get(possession, id)
