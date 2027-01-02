'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import {
  countLuckyBag,
  luckyBagLabel,
  luckyBagServants,
  type Holdings,
  type LuckyBagCount,
  type LuckyBagSortMode,
  type NpRisers,
} from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'
import { QuestHitsAverage } from '../gacha/np-verdict'
import { ServantRow } from '../gacha/servant-row'
import { ServantButton } from './servant-button'
import type { NpReady } from './use-np'

type BagCardProps = {
  bag: DashboardGacha
  mode: LuckyBagSortMode
  holdings: Holdings
  wanted: ReadonlySet<number>
  onToggle: (id: number) => void
  /** 宝具の判定があるとき（宝具を重ねたい順で、データを読めた）だけ渡す */
  np?: { board: NpReady; risers: NpRisers }
}

const Basis = ({ count, mode, np }: { count: LuckyBagCount; mode: LuckyBagSortMode; np?: NpReady }) => {
  const { t } = useTranslation('luckyBag')
  if (np) {
    return (
      <>
        <span>
          {t('count-up', 'top3 が上がる')}{' '}
          <b className={`text-xl ${count.up > 0 ? 'text-[color:var(--green)]' : 'text-[color:var(--text3)]'}`}>
            {count.up}
          </b>{' '}
          {t('count-up-total', '/ {{total}}騎', { total: count.total })}
        </span>
        {count.special > 0 && <span>{t('count-special', '特攻なら +{{n}}', { n: count.special })}</span>}
        <QuestHitsAverage hits={count.hits} servants={count.total} questTotal={np.ranking.questTotal} />
      </>
    )
  }
  return (
    <span>
      {mode === 'np'
        ? t('count-stackable', '重ねられる {{total}}騎中{{n}}騎', { total: count.total, n: count.stackable })
        : t('count-unowned', '未所持 {{total}}騎中{{n}}騎', { total: count.total, n: count.unowned })}
    </span>
  )
}

const NpRows = ({ bag, wanted, onToggle, np }: Pick<BagCardProps, 'bag' | 'wanted' | 'onToggle'> & { np: NpReady }) => (
  <div>
    {luckyBagServants(bag).map((servant) => (
      <ServantRow
        key={servant.id}
        servant={servant}
        judgement={np.judge(servant.id)}
        npLv={np.holdings.get(servant.id)}
        lv={new Map(Object.entries(np.levels)).get(String(servant.id))?.lv}
        wanted={wanted.has(servant.id)}
        skipped={np.skipped.has(servant.id)}
        onToggleWanted={onToggle}
        onToggleSkip={np.toggleSkip}
      />
    ))}
  </div>
)

const Faces = ({ bag, holdings, wanted, onToggle }: Omit<BagCardProps, 'mode' | 'np'>) => (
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
)

export const BagCard = ({ mode, np, ...props }: BagCardProps) => {
  const { t } = useTranslation('luckyBag')
  const { bag, holdings, wanted, onToggle } = props
  const count = countLuckyBag(bag, holdings, wanted, np?.risers)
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
          <p className="flex flex-wrap items-baseline gap-x-3 text-xs font-bold">
            <Basis count={count} mode={mode} np={np?.board} />
            {count.wanted > 0 && (
              <span className="text-[color:var(--red)]">
                {t('count-wanted', 'ほしい {{n}}騎', { n: count.wanted })}
              </span>
            )}
          </p>
          {np ? (
            <NpRows bag={bag} wanted={wanted} onToggle={onToggle} np={np.board} />
          ) : (
            <Faces {...props} />
          )}
        </>
      )}
    </li>
  )
}
