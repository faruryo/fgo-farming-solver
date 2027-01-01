'use client'

import React, { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  luckyBagServants,
  type Holdings,
  type LuckyBagSortMode,
} from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'
import { BagCard } from './bag-card'
import { BottomBar } from './bottom-bar'
import { Note } from './note'
import { ClearWantedButton, SortToggle } from './toolbar'
import { useShownOrder, type useWantedMarks } from './use-board-state'

type BagListProps = {
  bags: DashboardGacha[]
  holdings: Holdings
  wanted: ReadonlySet<number>
  marks: ReturnType<typeof useWantedMarks>
  sortMode: LuckyBagSortMode
  setSortMode: (mode: LuckyBagSortMode) => void
}

type ListHeaderProps = {
  title: string
  headingRef: React.RefObject<HTMLHeadingElement | null>
  children: React.ReactNode
}

/** 印の有無でボタンが出入りしても下の一覧が動かないよう、行の高さを先に取る */
const ListHeader = ({ title, headingRef, children }: ListHeaderProps) => (
  <div className="flex min-h-11 items-center justify-between gap-2">
    <h3
      ref={headingRef}
      tabIndex={-1}
      className="scroll-mt-2 text-[15px] font-bold text-[color:var(--navy)]"
    >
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

const UnenteredNpNote = ({
  bags,
  holdings,
}: Pick<BagListProps, 'bags' | 'holdings'>) => {
  const { t } = useTranslation('luckyBag')
  const servants = bags.flatMap(luckyBagServants)
  if (!servants.some((s) => holdings.get(s.id) === null)) return null
  return (
    <Note
      text={t(
        'np-unentered',
        '宝具Lv が未入力の所持サーヴァントは、重ねられるものとして数えています。',
      )}
      linkLabel={t('np-unentered-link', '育成素材計算機で宝具Lv を入れる')}
    />
  )
}

export const BagList = ({
  bags,
  holdings,
  wanted,
  marks,
  sortMode,
  setSortMode,
}: BagListProps) => {
  const { t } = useTranslation('luckyBag')
  const order = useShownOrder(bags, sortMode, holdings, wanted)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  /** 押したボタンは消えるので、フォーカスを一覧の見出しへ移す */
  const focusHeading = () => headingRef.current?.focus({ preventScroll: true })

  return (
    <>
      <ListHeader
        title={t('list-title', '福袋の一覧 {{n}}種', { n: bags.length })}
        headingRef={headingRef}
      >
        <ClearWantedButton
          count={marks.count}
          onClear={marks.clear}
          undoRef={undoRef}
        />
      </ListHeader>
      <SortToggle mode={sortMode} onChange={setSortMode} />
      {sortMode === 'np' && <UnenteredNpNote bags={bags} holdings={holdings} />}
      <BagGrid
        bags={order.shown}
        mode={sortMode}
        holdings={holdings}
        wanted={wanted}
        onToggle={marks.toggle}
      />
      <BottomBar
        canUndo={marks.canUndo}
        stale={order.stale}
        wantedCount={marks.count}
        undoRef={undoRef}
        onUndo={() => {
          marks.undo()
          focusHeading()
        }}
        onResort={() => {
          order.resort()
          focusHeading()
          headingRef.current?.scrollIntoView({
            behavior: 'instant',
            block: 'start',
          })
        }}
      />
    </>
  )
}
