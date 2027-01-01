'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'
import { useDashboardMeta } from '../../hooks/use-dashboard-meta'
import { useGachaWanted } from '../../hooks/use-gacha-wanted'
import { recordOrEmpty, useLocalStorage } from '../../hooks/use-local-storage'
import { useServantLevels } from '../../hooks/use-servant-levels'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import {
  isLuckyBag,
  LUCKY_BAG_SORT_MODES,
  readHoldings,
  type LuckyBagSortMode,
} from '../../lib/lucky-bag'
import { LuckyBagBoard } from './board'

const EMPTY: Record<string, unknown> = {}

const toSortMode = (v: unknown): LuckyBagSortMode =>
  LUCKY_BAG_SORT_MODES.find((m) => m === v) ?? 'unowned'

/** 端末の保存値。所持は読むだけで、印と並び順も操作するまで書かない。 */
const useLuckyBagStore = () => {
  const [material, , materialLoaded] = useLocalStorage<Record<string, unknown>>(
    STORAGE_KEYS.MATERIAL,
    EMPTY,
    {
      lazyWrite: true,
      onGet: recordOrEmpty,
    },
  )
  const { levels, loaded: levelsLoaded } = useServantLevels()
  const { wanted, setWanted, loaded: wantedLoaded } = useGachaWanted()
  const [sortMode, setSortMode, sortLoaded] = useLocalStorage<LuckyBagSortMode>(
    STORAGE_KEYS.LUCKY_BAG_SORT_MODE,
    'unowned',
    { lazyWrite: true, onGet: toSortMode },
  )
  const holdings = useMemo(
    () => readHoldings(material, levels),
    [material, levels],
  )
  return {
    loaded: materialLoaded && levelsLoaded && wantedLoaded && sortLoaded,
    holdings,
    wanted,
    setWanted,
    sortMode,
    setSortMode,
  }
}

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
  const { loaded, ...store } = useLuckyBagStore()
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
  return <LuckyBagBoard bags={bags} {...store} />
}
