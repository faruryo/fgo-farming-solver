'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import {
  countLuckyBag,
  luckyBagLabel,
  luckyBagServants,
  type Holdings,
  type LuckyBagSortMode,
} from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'
import { ServantButton } from './servant-button'

type BagCardProps = {
  bag: DashboardGacha
  mode: LuckyBagSortMode
  holdings: Holdings
  wanted: ReadonlySet<number>
  onToggle: (id: number) => void
}

export const BagCard = ({
  bag,
  mode,
  holdings,
  wanted,
  onToggle,
}: BagCardProps) => {
  const { t } = useTranslation('luckyBag')
  const count = countLuckyBag(bag, holdings, wanted)
  const basis =
    mode === 'np'
      ? t('count-stackable', '重ねられる {{total}}騎中{{n}}騎', {
          total: count.total,
          n: count.stackable,
        })
      : t('count-unowned', '未所持 {{total}}騎中{{n}}騎', {
          total: count.total,
          n: count.unowned,
        })
  const highlight =
    count.wanted > 0
      ? 'border-[color:var(--gold2)] shadow-[0_0_0_2px_var(--gold2)]'
      : 'border-[color:var(--border)]'

  return (
    <li
      className={`flex flex-col gap-2 rounded-xl border bg-[color:var(--panel2)] p-3 ${highlight}`}
    >
      <h4 className="text-sm font-bold text-[color:var(--navy)] [overflow-wrap:anywhere]">
        {luckyBagLabel(bag.name)}
      </h4>
      {count.total === 0 ? (
        <p className="text-xs text-[color:var(--text2)]">
          {t('no-data', '対象のデータがまだありません。')}
        </p>
      ) : (
        <>
          <p className="flex flex-wrap gap-x-3 text-xs font-bold">
            <span>{basis}</span>
            {count.wanted > 0 && (
              <span className="text-[color:var(--red)]">
                {t('count-wanted', 'ほしい {{n}}騎', { n: count.wanted })}
              </span>
            )}
          </p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(64px,1fr))] gap-2">
            {luckyBagServants(bag).map((servant) => (
              <ServantButton
                key={servant.id}
                servant={servant}
                npLv={holdings.get(servant.id)}
                wanted={wanted.has(servant.id)}
                onToggle={onToggle}
              />
            ))}
          </div>
        </>
      )}
    </li>
  )
}
