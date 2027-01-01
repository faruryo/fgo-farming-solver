'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import {
  isFirstMeetBag,
  type Holdings,
  type LuckyBagSortMode,
} from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'
import { BagList } from './bag-list'
import { FirstMeetSection } from './first-meet'
import { Note } from './note'
import { useWantedMarks } from './use-board-state'
import type { NpBoard } from './use-np'

type BoardProps = {
  bags: DashboardGacha[]
  holdings: Holdings
  wanted: ReadonlySet<number>
  setWanted: (ids: Iterable<number>, on: boolean) => void
  sortMode: LuckyBagSortMode
  setSortMode: (mode: LuckyBagSortMode) => void
  np: NpBoard | null
}

const formatEnd = (closedAt: number): string =>
  new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(closedAt * 1000)

/** 判定を出すときは、顔を押す代わりに何が分かるかを書く */
const Lead = ({ count, end, judging }: { count: number; end: string; judging: boolean }) => {
  const { t } = useTranslation('luckyBag')
  return (
    <p className="text-[13px] text-[color:var(--text2)]">
      {judging
        ? t('lead-np', '開催中の福袋 {{n}}種（{{end}} まで）。重ねると、手持ちの中の top3 が上がる騎を探します。', { n: count, end })
        : t(
            'lead',
            '開催中の福袋 {{n}}種（{{end}} まで）。ほしいサーヴァントの顔を押して、どれを引くか見比べます。',
            { n: count, end },
          )}
    </p>
  )
}

/** 「重ねなくていい」を切り替える前に before を呼ぶ */
const withSkipHook = (np: NpBoard, before: () => void): NpBoard => ({
  ...np,
  toggleSkip: (id) => {
    before()
    np.toggleSkip(id)
  },
})

export const LuckyBagBoard = ({
  bags,
  holdings,
  wanted,
  setWanted,
  sortMode,
  setSortMode,
  np,
}: BoardProps) => {
  const { t } = useTranslation('luckyBag')
  const firstBags = bags.filter((b) => isFirstMeetBag(b.name))
  const listBags = bags.filter((b) => !isFirstMeetBag(b.name))
  const marks = useWantedMarks({
    bags: listBags,
    firstBags,
    holdings,
    wanted,
    setWanted,
  })
  const end = formatEnd(Math.min(...bags.map((b) => b.closedAt)))

  return (
    <div className="flex flex-col gap-4">
      <Lead count={bags.length} end={end} judging={np !== null && np.status !== 'failed'} />
      {holdings.size === 0 && (
        <Note
          text={t(
            'no-holdings',
            '所持サーヴァントを入れると、手持ちに合わせて並びます。',
          )}
          linkLabel={t('no-holdings-link', '育成素材計算機で所持を入れる')}
        />
      )}
      {firstBags.map((bag) => (
        <FirstMeetSection
          key={bag.id}
          bag={bag}
          holdings={holdings}
          wanted={wanted}
          onToggle={marks.toggle}
        />
      ))}
      <BagList
        bags={listBags}
        holdings={holdings}
        wanted={wanted}
        marks={marks}
        sortMode={sortMode}
        setSortMode={setSortMode}
        np={np && withSkipHook(np, marks.forgetCleared)}
      />
    </div>
  )
}
