'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { getClassIconUrl } from '../../lib/get-class-icon-url'
import {
  firstMeetRest,
  groupByClass,
  luckyBagLabel,
  luckyBagServants,
  type GachaServant,
  type Holdings,
} from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'
import { classNameJa } from '../gacha/np-labels'
import { ServantButton } from './servant-button'

type PickProps = {
  rest: GachaServant[]
  wanted: ReadonlySet<number>
  onToggle: (id: number) => void
}

const ClassGroups = ({ rest, wanted, onToggle }: PickProps) => {
  const { t } = useTranslation('luckyBag')
  return groupByClass(rest).map(({ className, servants }) => {
    const icon = className ? getClassIconUrl(className, 5) : ''
    const name = classNameJa(className) ?? t('class-other', 'その他')
    return (
      <div key={className ?? 'other'} className="mb-4">
        <h4 className="mb-2 flex items-center gap-2 border-b border-[color:var(--border)] pb-1 text-xs font-bold text-[color:var(--text2)]">
          {icon && (
            <Image
              src={icon}
              alt=""
              width={18}
              height={18}
              unoptimized
              className="size-[18px]"
            />
          )}
          {t('class-count', '{{name}} {{n}}騎', { name, n: servants.length })}
        </h4>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2">
          {servants.map((servant) => (
            <ServantButton
              key={servant.id}
              servant={servant}
              npLv={undefined}
              wanted={wanted.has(servant.id)}
              onToggle={onToggle}
            />
          ))}
        </div>
      </div>
    )
  })
}

type FirstMeetProps = {
  bag: DashboardGacha
  holdings: Holdings
  wanted: ReadonlySet<number>
  onToggle: (id: number) => void
}

export const FirstMeetSection = ({
  bag,
  holdings,
  wanted,
  onToggle,
}: FirstMeetProps) => {
  const { t } = useTranslation('luckyBag')
  const { rest, wanted: wantedCount } = firstMeetRest(bag, holdings, wanted)
  let summary = t('first-rest', '未所持 {{rest}}騎のうち、ほしい {{n}}騎', {
    rest: rest.length,
    n: wantedCount,
  })
  if (rest.length === 0)
    summary = t(
      'first-all-owned',
      '対象の★5をすべて持っているので、引いても新しいサーヴァントは来ません。',
    )
  if (luckyBagServants(bag).length === 0)
    summary = t('no-data', '対象のデータがまだありません。')

  return (
    <section
      aria-label={luckyBagLabel(bag.name)}
      className="rounded-xl border border-[color:var(--gold2)] bg-[color:var(--panel2)] p-3"
    >
      <h3 className="text-[15px] font-bold text-[color:var(--navy)] [overflow-wrap:anywhere]">
        {luckyBagLabel(bag.name)}
      </h3>
      <p className="my-1 text-sm font-bold">{summary}</p>
      {rest.length > 0 && (
        <>
          <p className="text-xs text-[color:var(--text2)]">
            {t('first-odds', '未召喚の★5から1騎が、均等な確率で来ます。')}
          </p>
          <details>
            <summary className="min-h-11 cursor-pointer content-center text-[13px] font-bold text-[color:var(--navy)]">
              {t('first-pick', '未所持の★5から、ほしいサーヴァントを選ぶ')}
            </summary>
            <ClassGroups rest={rest} wanted={wanted} onToggle={onToggle} />
          </details>
        </>
      )}
    </section>
  )
}
