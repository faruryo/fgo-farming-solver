'use client'

import React, { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useShownOrder } from '../../hooks/use-shown-order'
import type { DashboardGacha } from '../../lib/master-data/types'
import { pickupTargets, sortPickups } from '../../lib/pickup-gacha'
import { BottomBar } from '../lucky-bag/bottom-bar'
import { PickupCard, type PickupCardProps } from './pickup-card'

type PickupListProps = PickupCardProps & {
  gachas: DashboardGacha[]
  /** 変わったら並べ直す */
  orderKey: string
}

export const PickupList = ({ gachas, orderKey, ...card }: PickupListProps) => {
  const { t } = useTranslation('gacha')
  const order = useShownOrder(sortPickups(gachas, card.marks, card.judge), orderKey)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const onScreen = [...new Set(gachas.flatMap(pickupTargets).map(s => s.id))]
  const wantedCount = onScreen.filter(id => card.marks.wanted.has(id)).length

  return (
    <>
      <h3
        ref={headingRef}
        tabIndex={-1}
        className="scroll-mt-2 text-[15px] font-bold text-[color:var(--navy)]"
      >
        {t('pickup-list-title', '召喚の一覧 {{n}}種', { n: gachas.length })}
      </h3>
      <ul className="grid list-none grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-3">
        {order.shown.map(gacha => (
          <PickupCard key={gacha.id} gacha={gacha} {...card} />
        ))}
      </ul>
      <BottomBar
        canUndo={false}
        stale={order.stale}
        wantedCount={wantedCount}
        staleNotice={wantedCount === 0}
        undoRef={undoRef}
        onUndo={() => {}}
        onResort={() => {
          order.resort()
          // 押したボタンは消えるので、フォーカスを一覧の見出しへ移す
          headingRef.current?.focus({ preventScroll: true })
          headingRef.current?.scrollIntoView({ behavior: 'instant', block: 'start' })
        }}
      />
    </>
  )
}
