'use client'

import { useState } from 'react'
import type { Item } from '../../../interfaces/atlas-academy'
import type { useDrops } from '../../../hooks/use-drops'
import type { useStockTarget } from '../../../hooks/use-stock-target'
import type { ExchangeTicket } from '../../../lib/exchange-tickets'
import type { DenominatorMode } from '../../../lib/material-selection-advisor'
import { countOf } from './format'
import { TicketPanel, type Exchange } from './ticket-panel'
import { TicketSelect } from './ticket-select'

type DropsState = ReturnType<typeof useDrops>

export type ExchangeTicketAdvisorProps = {
  /** 今使える交換券（期限の近い順、1件以上）。 */
  tickets: ExchangeTicket[]
  itemsById: Map<string, Item>
  dropItemByAtlasId: Map<string, DropsState['items'][number]>
  drops: DropsState
  questIds: string[]
  /** 短縮ID -> 不足数。所持数が未入力の素材は、備えの評価では入らない。 */
  fullNeed: Record<string, number>
  /** Atlas ID -> 不足数。 */
  deficiencyFor: (id: string) => number
  /** Atlas ID -> 所持数。券の枚数も券の ID で入る。 */
  possession: Record<string, number | undefined>
  onPossessionChange: (id: string, value: number | undefined) => void
  mode: DenominatorMode
  purpose: ReturnType<typeof useStockTarget>['purpose']
}

export const ExchangeTicketAdvisor = (props: ExchangeTicketAdvisorProps) => {
  const { tickets, possession } = props
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // 券を切り替えても「元に戻す」が残るよう、パネルの外に持つ
  const [lastExchange, setLastExchange] = useState<Exchange | null>(null)
  // 確定後に値が変わったら捨てる。後で同じ値に戻っても、別の変更を上書きしないよう復活させない
  if (
    lastExchange &&
    (countOf(possession, lastExchange.ticketId) !== lastExchange.countAfter ||
      countOf(possession, lastExchange.itemId) !== lastExchange.ownedAfter)
  ) {
    setLastExchange(null)
  }
  const [now] = useState(() => Date.now())
  const selected = tickets.find((ticket) => ticket.id === selectedId)
  return (
    <div className="flex flex-col gap-3">
      <TicketSelect tickets={tickets} selected={selected} possession={possession} now={now} onSelect={setSelectedId} />
      {selected && (
        <TicketPanel
          // 券を切り替えたら編集欄を閉じる
          key={selected.id}
          {...props}
          ticket={selected}
          now={now}
          lastExchange={lastExchange}
          onLastExchangeChange={setLastExchange}
        />
      )}
    </div>
  )
}
