'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'
import { useDashboardMeta } from '../../hooks/use-dashboard-meta'
import { isLuckyBag } from '../../lib/lucky-bag'
import { LuckyBagBoard } from './board'
import { useLuckyBagStore } from './use-lucky-bag-store'
import { useNpBoard } from './use-np'

const Loading = () => {
  const { t } = useTranslation('luckyBag')
  return (
    <div
      role="status"
      aria-label={t('loading', '読み込み中')}
      className="flex flex-col gap-3"
    >
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}

export const LuckyBagPicker = () => {
  const { t } = useTranslation('luckyBag')
  const { data, isLoading, error } = useDashboardMeta()
  const { loaded, levels, npView, setNpView, skipped, toggleSkip, ...store } = useLuckyBagStore()
  const np = useNpBoard(loaded && store.sortMode === 'np', {
    holdings: store.holdings,
    levels,
    view: npView,
    setView: setNpView,
    skipped,
    toggleSkip,
  })
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const bags = useMemo(
    () =>
      (data?.gachas ?? []).filter(
        (g) => isLuckyBag(g.name) && g.closedAt * 1000 > now,
      ),
    [data, now],
  )

  if (isLoading || !loaded) return <Loading />
  // 元データが無いとき、API は 200 で updatedAt: 0 と空の gachas を返す。
  if (error || !data || data.updatedAt === 0) {
    return (
      <p role="alert">
        {t(
          'load-error',
          '開催中の召喚を読み込めませんでした。時間をおいて再読み込みしてください。',
        )}
      </p>
    )
  }
  if (bags.length === 0) return <p>{t('none', '開催中の福袋はありません。')}</p>
  return <LuckyBagBoard bags={bags} {...store} np={np} />
}
