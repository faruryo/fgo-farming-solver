import type { ExchangeTicket } from '../../../lib/exchange-tickets'
import { allocateTickets, rateTicketOptions } from '../../../lib/material-selection-advisor'
import type { ExchangeTicketAdvisorProps } from './exchange-ticket-advisor'
import { countOf } from './format'

export type RatedMaterial = {
  id: string
  deficiency: number
  value: number
  selfCost: number | null
  recommended: number
  /** 備えの評価で所持数が未入力のため、不足が分からない素材。 */
  unknown: boolean
}

export type TicketRating = {
  /** 表示順。 */
  rows: RatedMaterial[]
  /** おすすめに使わず余る枚数。 */
  leftover: number
}

/** 選んだ券の素材を評価する。おすすめは持っている券すべてを同時に使う前提。 */
export const rateTicket = (
  {
    tickets,
    dropItemByAtlasId,
    drops,
    questIds,
    fullNeed,
    deficiencyFor,
    possession,
    mode,
    purpose,
  }: Omit<ExchangeTicketAdvisorProps, 'itemsById' | 'onPossessionChange'>,
  ticket: ExchangeTicket,
): TicketRating => {
  const shortIdOf = (id: string) => dropItemByAtlasId.get(id)?.id ?? ''
  const isUnknown = (id: string) => purpose === 'reserve' && countOf(possession, id) === undefined
  const candidates = ticket.itemIds.map((id) => ({
    id,
    shortId: shortIdOf(id),
    deficiency: isUnknown(id) ? 0 : deficiencyFor(id),
  }))
  const held = tickets
    .map(({ id, itemIds }) => ({ id, count: countOf(possession, id) ?? 0, shortIds: itemIds.map(shortIdOf) }))
    .filter(({ count }) => count > 0)
  const heldIndex = held.findIndex(({ id }) => id === ticket.id)
  const counts = heldIndex < 0 ? undefined : allocateTickets(drops, fullNeed, held, mode, questIds).at(heldIndex)

  const rows = rateTicketOptions(drops, fullNeed, candidates, mode, questIds).map((option) => ({
    id: option.id,
    deficiency: option.deficiency,
    value: option.value,
    selfCost: option.selfCost,
    recommended: counts?.get(option.shortId) ?? 0,
    unknown: isUnknown(option.id),
  }))
  const used = rows.reduce((sum, row) => sum + row.recommended, 0)
  return { rows, leftover: (countOf(possession, ticket.id) ?? 0) - used }
}
