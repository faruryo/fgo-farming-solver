'use client'

import React, { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'
import {
  luckyBagServants,
  npRisers,
  type Holdings,
  type LuckyBagSortMode,
} from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'
import { BagCard } from './bag-card'
import { BottomBar } from './bottom-bar'
import { NpNote } from '../gacha/np-note'
import { NpHead } from './np-head'
import { ClearWantedButton, SortToggle } from './toolbar'
import { useShownBags, type useWantedMarks } from './use-board-state'
import type { NpBoard } from './use-np'

type BagListProps = {
  bags: DashboardGacha[]
  holdings: Holdings
  wanted: ReadonlySet<number>
  marks: ReturnType<typeof useWantedMarks>
  sortMode: LuckyBagSortMode
  setSortMode: (mode: LuckyBagSortMode) => void
  /** 宝具を重ねたい順でなければ null */
  np: NpBoard | null
}

type ListHeaderProps = {
  title: string
  headingRef?: React.RefObject<HTMLHeadingElement | null>
  children: React.ReactNode
}

const HEADING_CLASS = 'scroll-mt-2 text-[15px] font-bold text-[color:var(--navy)]'

/** 印の有無でボタンが出入りしても下の一覧が動かないよう、行の高さを先に取る */
const ListHeader = ({ title, headingRef, children }: ListHeaderProps) => (
  <div className="flex min-h-11 items-center justify-between gap-2">
    <h3 ref={headingRef} tabIndex={-1} className={HEADING_CLASS}>
      {title}
    </h3>
    {children}
  </div>
)

type BagGridProps = Omit<React.ComponentProps<typeof BagCard>, 'bag'> & {
  bags: DashboardGacha[]
}

const BagGrid = ({ bags, ...props }: BagGridProps) => (
  <ul className="grid list-none grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-3">
    {bags.map((bag) => (
      <BagCard key={bag.id} bag={bag} {...props} />
    ))}
  </ul>
)

const GridSkeleton = () => {
  const { t } = useTranslation('luckyBag')
  return (
    <div role="status" aria-label={t('loading', '読み込み中')} className="flex flex-col gap-3">
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}

/** 並びと折りたたみ。宝具の判定があれば、それで数える */
const useBagOrder = ({ bags, sortMode, holdings, wanted, np }: Omit<BagListProps, 'marks' | 'setSortMode'>) => {
  const targetIds = [...new Set(bags.flatMap(luckyBagServants).map((s) => s.id))]
  const ready = np?.status === 'ready' ? np : null
  const risers = ready ? npRisers(targetIds, ready.judge, ready.skipped) : undefined
  const viewKey = ready
    ? [ready.view.role, ready.view.berserker, ready.view.unentered].join()
    : (np?.status ?? '')
  const order = useShownBags(bags, sortMode, holdings, wanted, { key: viewKey, risers })
  return { order, targetIds, judged: ready && risers ? { board: ready, risers } : undefined }
}

type BagSectionsProps = Omit<BagGridProps, 'bags'> & {
  order: ReturnType<typeof useShownBags>
  headingRef: React.RefObject<HTMLHeadingElement | null>
}

const BagSections = ({ order, headingRef, ...props }: BagSectionsProps) => {
  const { t } = useTranslation('luckyBag')
  const none = order.shown.length === 0 && order.quiet.length > 0
  return (
    <>
      {props.np && (
        <h3 ref={headingRef} tabIndex={-1} className={HEADING_CLASS}>
          {t('worth-title', '重ねる価値がありそうな福袋 {{n}}種', { n: order.shown.length })}
        </h3>
      )}
      {none && (
        <p className="text-[13px]">{t('worth-none', '当てはまる福袋はありません。比べ方を変えるか、下の一覧から選んでください。')}</p>
      )}
      <BagGrid bags={order.shown} {...props} />
      {order.quiet.length > 0 && (
        <details open={none}>
          <summary className="min-h-11 cursor-pointer content-center text-sm font-bold text-[color:var(--navy)]">
            {t('quiet-title', 'top3 が上がる騎のいない福袋 {{n}}種', { n: order.quiet.length })}
          </summary>
          <BagGrid bags={order.quiet} {...props} />
        </details>
      )}
    </>
  )
}

export const BagList = ({ marks, setSortMode, ...input }: BagListProps) => {
  const { bags, holdings, wanted, sortMode, np } = input
  const { t } = useTranslation('luckyBag')
  const { order, targetIds, judged } = useBagOrder(input)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  /** 押したボタンは消えるので、フォーカスを一覧の見出しへ移す */
  const focusHeading = () => headingRef.current?.focus({ preventScroll: true })

  return (
    <>
      <ListHeader
        title={t('list-title', '福袋の一覧 {{n}}種', { n: bags.length })}
        headingRef={judged ? undefined : headingRef}
      >
        <ClearWantedButton count={marks.count} onClear={marks.clear} undoRef={undoRef} />
      </ListHeader>
      <SortToggle mode={sortMode} onChange={setSortMode} />
      {np && <NpHead np={np} targetIds={targetIds} />}
      {np?.status === 'loading' ? (
        <GridSkeleton />
      ) : (
        <BagSections
          order={order}
          headingRef={headingRef}
          np={judged}
          mode={sortMode}
          holdings={holdings}
          wanted={wanted}
          onToggle={marks.toggle}
        />
      )}
      {judged && <NpNote quests={judged.board.ranking.questTotal > 0} />}
      <BottomBar
        canUndo={marks.canUndo}
        stale={order.stale}
        wantedCount={marks.count}
        staleNotice={sortMode === 'np' && marks.count === 0}
        undoRef={undoRef}
        onUndo={() => {
          marks.undo()
          focusHeading()
        }}
        onResort={() => {
          order.resort()
          focusHeading()
          headingRef.current?.scrollIntoView({ behavior: 'instant', block: 'start' })
        }}
      />
    </>
  )
}
