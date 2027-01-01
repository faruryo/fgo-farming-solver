'use client'

import { useState } from 'react'
import { useShownOrder } from '../../hooks/use-shown-order'
import {
  countLuckyBag,
  firstMeetRest,
  isQuietBag,
  luckyBagServants,
  sortLuckyBags,
  type Holdings,
  type LuckyBagSortMode,
  type NpRisers,
} from '../../lib/lucky-bag'
import type { DashboardGacha } from '../../lib/master-data/types'

type OrderNp = {
  /** 比べ方が変わると変わる文字列。変わったら並べ直す */
  key: string
  /** 宝具の判定があるときだけ渡す */
  risers?: NpRisers
}

/** 福袋の並びと、折りたたむ福袋。取り直すのは、開いたとき・並び順か比べ方が変わったとき・`resort` を呼んだときだけ */
export const useShownBags = (
  bags: readonly DashboardGacha[],
  mode: LuckyBagSortMode,
  holdings: Holdings,
  wanted: ReadonlySet<number>,
  { key, risers }: OrderNp,
) => {
  const current = sortLuckyBags(bags, mode, holdings, wanted, risers).map((bag) => ({
    id: bag.id,
    bag,
    quiet: risers !== undefined && isQuietBag(countLuckyBag(bag, holdings, wanted, risers)),
  }))
  const { shown, stale, resort } = useShownOrder(current, `${mode} ${key}`)
  return {
    shown: shown.filter((e) => !e.quiet).map((e) => e.bag),
    quiet: shown.filter((e) => e.quiet).map((e) => e.bag),
    stale,
    resort,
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
    /** 「すべて外す」の後に別の印を付けたら、「元に戻す」でその印を消さないように、戻せなくする */
    forgetCleared: () => setCleared(null),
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
