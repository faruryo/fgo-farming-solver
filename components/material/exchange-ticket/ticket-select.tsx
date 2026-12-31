'use client'

import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ExchangeTicket } from '../../../lib/exchange-tickets'
import { getItemIconUrl } from '../../../lib/get-item-icon-url'
import { countOf, formatDue, isDueSoon, shortTicketName } from './format'

type Props = {
  tickets: ExchangeTicket[]
  selected: ExchangeTicket | undefined
  possession: Record<string, number | undefined>
  now: number
  onSelect: (id: string | null) => void
}

const TicketLabel = ({ ticket, count, now }: { ticket: ExchangeTicket; count: number; now: number }) => {
  const { t } = useTranslation('material')
  const soon = count > 0 && isDueSoon(ticket, now)
  const due = t('exchange-ticket-until', '{{date}}まで', { date: formatDue(ticket.endedAt, false) })
  return (
    <span className="flex w-full min-w-0 items-center gap-2">
      <Image src={getItemIconUrl(ticket.icon)} alt="" width={32} height={32} className="shrink-0" />
      <span className="min-w-0 flex-1 font-semibold whitespace-normal">{shortTicketName(ticket.name)}</span>
      <span
        className={soon ? 'shrink-0 text-xs font-bold' : 'shrink-0 text-xs'}
        style={{ color: soon ? 'var(--red)' : 'var(--text2)' }}
      >
        {t('exchange-ticket-summary', '{{n}}枚・{{due}}', { n: count, due })}
      </span>
    </span>
  )
}

const SoonLines = ({ tickets, selected, possession, now }: Omit<Props, 'onSelect'>) => {
  const { t } = useTranslation('material')
  return tickets
    .filter((x) => x.id !== selected?.id && (countOf(possession, x.id) ?? 0) > 0 && isDueSoon(x, now))
    .map((x) => (
      <p key={x.id} className="text-xs font-bold" style={{ color: 'var(--red)' }}>
        {t('exchange-ticket-soon', '{{name}}（{{n}}枚）は {{due}}', {
          name: x.name,
          n: countOf(possession, x.id),
          due: t('exchange-ticket-until', '{{date}}まで', { date: formatDue(x.endedAt, true) }),
        })}
      </p>
    ))
}

export const TicketSelect = ({ onSelect, ...props }: Props) => {
  const { t } = useTranslation('material')
  const { tickets, selected, possession, now } = props
  const label = (ticket: ExchangeTicket) => (
    <TicketLabel ticket={ticket} count={countOf(possession, ticket.id) ?? 0} now={now} />
  )
  return (
    <div className="flex flex-col gap-2">
      <Select value={selected?.id ?? null} onValueChange={onSelect}>
        <SelectTrigger
          aria-label={t('exchange-ticket-picker', '交換券')}
          className="w-full data-[size=default]:h-auto data-[size=default]:min-h-11"
          style={{ background: 'var(--panel2)' }}
        >
          <SelectValue>{selected ? label(selected) : t('exchange-ticket-placeholder', '交換券を選ぶ')}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {tickets.map((ticket) => (
            <SelectItem key={ticket.id} value={ticket.id} className="min-h-12">
              {label(ticket)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <SoonLines {...props} />
      {!selected && (
        <p className="text-xs" style={{ color: 'var(--text2)' }}>
          {t('exchange-ticket-hint', '選ぶと、どれをもらうとよいかが出ます。')}
        </p>
      )}
    </div>
  )
}
