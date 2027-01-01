'use client'

import { useState } from 'react'
import {
  firstMeetRest,
  luckyBagServants,
  sortLuckyBags,
  type Holdings,
  type LuckyBagSortMode,
} from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'

/** 表示中の順は、開いたとき・並び順が変わったとき・`resort` を呼んだときだけ計算し直す。 */
export const useShownOrder = (
  bags: readonly DashboardGacha[],
  mode: LuckyBagSortMode,
  holdings: Holdings,
  wanted: ReadonlySet<number>,
) => {
  const sortedIds = sortLuckyBags(bags, mode, holdings, wanted).map((b) => b.id)
  const [shown, setShown] = useState({ mode, ids: sortedIds })
  if (shown.mode !== mode) setShown({ mode, ids: sortedIds })
  const byId = new Map(bags.map((b) => [b.id, b]))
  const shownBags = shown.ids.flatMap((id) => byId.get(id) ?? [])
  return {
    shown: shownBags,
    // 終了して消えた福袋の分だけ違うときは、並びは変わっていない
    stale: sortedIds.join() !== shownBags.map((b) => b.id).join(),
    resort: () => setShown({ mode, ids: sortedIds }),
  }
}

type MarkParams = {
  bags: readonly DashboardGacha[]
  firstBags: readonly DashboardGacha[]
  holdings: Holdings
  wanted: ReadonlySet<number>
  setWanted: (ids: Iterable<number>, on: boolean) => void
}

/** 「すべて外す」と「元に戻す」。数えるのも外すのも、今の画面に顔が出ているサーヴァントの印だけ。 */
export const useWantedMarks = ({
  bags,
  firstBags,
  holdings,
  wanted,
  setWanted,
}: MarkParams) => {
  const [cleared, setCleared] = useState<number[] | null>(null)
  const onScreen = new Set(
    [
      ...bags.flatMap(luckyBagServants),
      ...firstBags.flatMap((bag) => firstMeetRest(bag, holdings, wanted).rest),
    ].map((s) => s.id),
  )
  const marked = [...onScreen].filter((id) => wanted.has(id))
  return {
    count: marked.length,
    canUndo: cleared !== null,
    toggle: (id: number) => {
      setCleared(null)
      setWanted([id], !wanted.has(id))
    },
    clear: () => {
      setCleared(marked)
      setWanted(marked, false)
    },
    undo: () => {
      if (cleared) setWanted(cleared, true)
      setCleared(null)
    },
  }
}
