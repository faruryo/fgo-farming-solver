'use client'

import { useCallback, useMemo } from 'react'
import { useGachaWanted, useNpSkip } from '../../hooks/use-gacha-wanted'
import { recordOrEmpty, useLocalStorage } from '../../hooks/use-local-storage'
import { useNpView } from '../../hooks/use-np-view'
import { useServantLevels } from '../../hooks/use-servant-levels'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { LUCKY_BAG_SORT_MODES, readHoldings, type LuckyBagSortMode } from '../../lib/lucky-bag'

const EMPTY: Record<string, unknown> = {}

const toSortMode = (v: unknown): LuckyBagSortMode => LUCKY_BAG_SORT_MODES.find((m) => m === v) ?? 'unowned'

/** 端末の保存値。所持は読むだけで、印・並び順・比べ方も操作するまで書かない。 */
export const useLuckyBagStore = () => {
  const [material, , materialLoaded] = useLocalStorage<Record<string, unknown>>(STORAGE_KEYS.MATERIAL, EMPTY, {
    lazyWrite: true,
    onGet: recordOrEmpty,
  })
  const { levels, loaded: levelsLoaded } = useServantLevels()
  const { wanted, setWanted, loaded: wantedLoaded } = useGachaWanted()
  const { skipped, setSkipped, loaded: skipLoaded } = useNpSkip()
  const { view: npView, setView: setNpView, loaded: viewLoaded } = useNpView()
  const [sortMode, setSortMode, sortLoaded] = useLocalStorage<LuckyBagSortMode>(
    STORAGE_KEYS.LUCKY_BAG_SORT_MODE,
    'unowned',
    { lazyWrite: true, onGet: toSortMode },
  )
  const toggleSkip = useCallback((id: number) => setSkipped([id], !skipped.has(id)), [skipped, setSkipped])
  const holdings = useMemo(() => readHoldings(material, levels), [material, levels])
  return {
    loaded: materialLoaded && levelsLoaded && wantedLoaded && skipLoaded && viewLoaded && sortLoaded,
    holdings,
    levels,
    wanted,
    setWanted,
    skipped,
    toggleSkip,
    sortMode,
    setSortMode,
    npView,
    setNpView,
  }
}
