'use client'

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/number-field'
import type { ExchangeTicket } from '../../../lib/exchange-tickets'
import type { ExchangeTicketAdvisorProps } from './exchange-ticket-advisor'
import { countOf, formatDue, isDueSoon } from './format'
import { MaterialList } from './material-list'
import { rateTicket } from './rate-ticket'

/** 直前に確定した交換。元に戻すために、確定の前後の値を持つ。 */
export type Exchange = {
  ticketId: string
  itemId: string
  qty: number
  countBefore: number
  countAfter: number
  ownedBefore: number | undefined
  ownedAfter: number
}

type Props = ExchangeTicketAdvisorProps & {
  ticket: ExchangeTicket
  now: number
  lastExchange: Exchange | null
  onLastExchangeChange: (exchange: Exchange | null) => void
}

/** 操作で現れる要素へ、描画された後にフォーカスを移す。外からの再描画では移さない。 */
const useFocusAfterRender = () => {
  const pending = useRef<string | null>(null)
  useEffect(() => {
    if (pending.current === null) return
    // 相手が無くても忘れる。残すと、後で現れたときに入力中の欄からフォーカスを奪う
    document.getElementById(pending.current)?.focus()
    pending.current = null
  })
  return (id: string) => {
    pending.current = id
  }
}

const PanelHeader = ({
  ticket,
  now,
  possession,
  countId,
  onPossessionChange,
}: Pick<Props, 'ticket' | 'now' | 'possession' | 'onPossessionChange'> & { countId: string }) => {
  const { t } = useTranslation('material')
  const soon = isDueSoon(ticket, now)
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2">
      <span className={soon ? 'text-xs font-bold' : 'text-xs'} style={{ color: soon ? 'var(--red)' : 'var(--text2)' }}>
        {t('exchange-ticket-until', '{{date}}まで', { date: formatDue(ticket.endedAt, true) })}
      </span>
      <div className="flex items-center gap-1 text-xs" style={{ color: 'var(--text2)' }}>
        <label htmlFor={countId}>{t('exchange-ticket-count', '持っている枚数')}</label>
        <NumberField
          id={countId}
          aria-label={t('exchange-ticket-count-label', '{{name}}の枚数', { name: ticket.name })}
          value={countOf(possession, ticket.id) ?? null}
          onValueChange={(value) => {
            if (value === null) onPossessionChange(ticket.id, undefined)
            else if (Number.isInteger(value) && value >= 0) onPossessionChange(ticket.id, value)
          }}
          className="h-10 w-16 text-right tabular-nums"
        />
        <span>{t('exchange-ticket-count-unit', '枚')}</span>
      </div>
    </div>
  )
}

const DoneBanner = ({
  exchange,
  name,
  undoId,
  onUndo,
}: {
  exchange: Exchange
  name: string
  undoId: string
  onUndo: () => void
}) => {
  const { t } = useTranslation('material')
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
      style={{ borderTop: '1px solid var(--border)', color: 'var(--green)' }}
    >
      <span>
        {t('exchange-ticket-done', '{{name}} +{{n}}（所持 {{before}}→{{after}}）', {
          name,
          n: exchange.qty,
          before: exchange.ownedBefore ?? t('exchange-ticket-unknown', '未入力'),
          after: exchange.ownedAfter,
        })}
      </span>
      <Button type="button" id={undoId} variant="outline" className="h-10 shrink-0" onClick={onUndo}>
        {t('exchange-ticket-undo', '元に戻す')}
      </Button>
    </div>
  )
}

/** 編集欄の開閉と、交換の確定・取り消し。 */
const useExchange = (
  { ticket, possession, onPossessionChange, lastExchange, onLastExchangeChange }: Props,
  idPrefix: string,
) => {
  const [editingId, setEditingId] = useState<string | null>(null)
  const focusLater = useFocusAfterRender()
  const countId = `${idPrefix}-count`
  const count = countOf(possession, ticket.id) ?? 0
  const undoable = lastExchange?.ticketId === ticket.id ? lastExchange : null

  const edit = (itemId: string) => {
    setEditingId(itemId)
    focusLater(`${idPrefix}-qty`)
  }
  const cancel = (itemId: string) => {
    setEditingId(null)
    focusLater(`${idPrefix}-did-${itemId}`)
  }
  const commit = (itemId: string, qty: number, ownedAfter: number) => {
    const ownedBefore = countOf(possession, itemId)
    const countAfter = count - qty
    onLastExchangeChange({ ticketId: ticket.id, itemId, qty, countBefore: count, countAfter, ownedBefore, ownedAfter })
    onPossessionChange(itemId, ownedAfter)
    onPossessionChange(ticket.id, countAfter)
    setEditingId(null)
    focusLater(`${idPrefix}-undo`)
  }
  const undo = (exchange: Exchange) => {
    onPossessionChange(exchange.itemId, exchange.ownedBefore)
    onPossessionChange(exchange.ticketId, exchange.countBefore)
    onLastExchangeChange(null)
    focusLater(countId)
  }
  return { editingId, count, countId, undoable, edit, cancel, commit, undo }
}

/**
 * スマホでは計算に時間がかかるので、打った数字を先に描いてから計算し直す。
 * 所持数・枚数・不足がずれた組み合わせで計算しないよう、入力をまとめて遅らせる。
 */
const useTicketRating = ({
  ticket,
  tickets,
  dropItemByAtlasId,
  drops,
  questIds,
  fullNeed,
  deficiencyFor,
  possession,
  mode,
  purpose,
}: Props) => {
  const input = useMemo(
    () => ({ tickets, dropItemByAtlasId, drops, questIds, fullNeed, deficiencyFor, possession, mode, purpose }),
    [tickets, dropItemByAtlasId, drops, questIds, fullNeed, deficiencyFor, possession, mode, purpose],
  )
  const deferred = useDeferredValue(input)
  return useMemo(() => rateTicket(deferred, ticket), [deferred, ticket])
}

export const TicketPanel = (props: Props) => {
  const { itemsById } = props
  const rating = useTicketRating(props)
  const idPrefix = useId()
  const exchange = useExchange(props, idPrefix)
  const { count, undoable } = exchange

  return (
    <div className="overflow-hidden rounded-lg" style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}>
      <PanelHeader {...props} countId={exchange.countId} />
      {undoable && (
        <DoneBanner
          exchange={undoable}
          name={itemsById.get(undoable.itemId)?.name ?? undoable.itemId}
          undoId={`${idPrefix}-undo`}
          onUndo={() => exchange.undo(undoable)}
        />
      )}
      <MaterialList
        {...props}
        {...rating}
        count={count}
        showCountHint={count === 0 && !undoable}
        editingId={exchange.editingId}
        idPrefix={idPrefix}
        onEdit={exchange.edit}
        onCancel={exchange.cancel}
        onCommit={exchange.commit}
      />
    </div>
  )
}
