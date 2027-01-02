'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { formatDuration } from '../../lib/format-duration'
import type { GachaServant } from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'
import type { NpRanking } from '../../lib/np-top3'
import { countPickup, pickupTargets, type PickupCount, type PickupMarks } from '../../lib/pickup-gacha'
import type { ServantLevel, ServantLevels } from '../../lib/servant-levels'
import { QuestHitsAverage } from './np-verdict'
import { ServantRow } from './servant-row'

export type PickupCardProps = {
  marks: PickupMarks
  levels: ServantLevels
  /** null は、宝具のデータが読めないとき */
  judge: NpRanking['judge'] | null
  questTotal: number
  onToggleWanted: (id: number) => void
  onToggleSkip: (id: number) => void
}

const Counts = ({ count, judged, questTotal }: { count: PickupCount; judged: boolean; questTotal: number }) => {
  const { t } = useTranslation(['gacha', 'luckyBag'])
  return (
    <p className="flex flex-wrap gap-x-3 text-xs font-bold">
      <span>
        {judged
          ? t('count-up', 'top3 が上がる {{n}} / {{total}}騎', { n: count.up, total: count.total })
          : t('luckyBag:count-unowned', '未所持 {{total}}騎中{{n}}騎', { n: count.unowned, total: count.total })}
      </span>
      {count.special > 0 && <span>{t('count-special', '特攻なら +{{n}}', { n: count.special })}</span>}
      <QuestHitsAverage hits={count.hits} servants={count.total} questTotal={questTotal} />
      {count.wanted > 0 && (
        <span className="text-[color:var(--red)]">
          {t('luckyBag:count-wanted', 'ほしい {{n}}騎', { n: count.wanted })}
        </span>
      )}
    </p>
  )
}

/** 判定を出さない★3以下は、顔と名前だけ */
const Faces = ({ servants }: { servants: GachaServant[] }) => (
  <ul className="flex list-none flex-wrap gap-2 border-t border-[color:var(--border)] pt-2">
    {servants.map(s => (
      <li key={s.id} className="flex w-16 flex-col items-center gap-1 text-center">
        <Image src={s.face} alt="" width={40} height={40} unoptimized className="size-10 rounded-full object-cover" />
        <span className="text-[11px] leading-tight [overflow-wrap:anywhere]">{s.name}</span>
      </li>
    ))}
  </ul>
)

export const PickupCard = ({ gacha, ...props }: PickupCardProps & { gacha: DashboardGacha }) => {
  const { marks, levels, judge, questTotal, onToggleWanted, onToggleSkip } = props
  const count = countPickup(gacha, marks, judge)
  const others = gacha.pickupServants.filter(s => s.rarity < 4)
  const highlight =
    count.wanted > 0
      ? 'border-[color:var(--gold2)] shadow-[0_0_0_2px_var(--gold2)]'
      : 'border-[color:var(--border)]'

  return (
    <li className={`flex flex-col gap-2 rounded-xl border bg-[color:var(--panel2)] p-3 ${highlight}`}>
      <h4 className="text-sm font-bold text-[color:var(--navy)] [overflow-wrap:anywhere]">
        {gacha.name.replace(/[\r\n]+/g, ' ')}
      </h4>
      <p className="text-xs text-[color:var(--text2)]">{formatDuration(gacha.closedAt)}</p>
      <Counts count={count} judged={judge !== null} questTotal={questTotal} />
      <div className="flex flex-col">
        {pickupTargets(gacha).map(servant => (
          <ServantRow
            key={servant.id}
            servant={servant}
            npLv={marks.holdings.get(servant.id)}
            lv={(Reflect.get(levels, servant.id) as ServantLevel | undefined)?.lv}
            judgement={judge?.(servant.id) ?? { kind: marks.holdings.has(servant.id) ? 'noData' : 'unowned' }}
            wanted={marks.wanted.has(servant.id)}
            skipped={marks.skipped.has(servant.id)}
            onToggleWanted={onToggleWanted}
            onToggleSkip={onToggleSkip}
          />
        ))}
      </div>
      {others.length > 0 && <Faces servants={others} />}
    </li>
  )
}
