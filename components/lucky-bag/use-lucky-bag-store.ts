'use client'

import { useCallback } from 'react'
import { useGachaWanted, useNpSkip } from '../../hooks/use-gacha-wanted'
import { useHoldings } from '../../hooks/use-holdings'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { useNpView } from '../../hooks/use-np-view'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { LUCKY_BAG_SORT_MODES, type LuckyBagSortMode } from '../../lib/lucky-bag'

const toSortMode = (v: unknown): LuckyBagSortMode => LUCKY_BAG_SORT_MODES.find((m) => m === v) ?? 'unowned'

/** 端末の保存値。所持は読むだけで、印・並び順・比べ方も操作するまで書かない。 */
export const useLuckyBagStore = () => {
  const { holdings, levels, loaded: holdingsLoaded } = useHoldings()
  const { wanted, setWanted, loaded: wantedLoaded } = useGachaWanted()
  const { skipped, setSkipped, loaded: skipLoaded } = useNpSkip()
  const { view: npView, setView: setNpView, loaded: viewLoaded } = useNpView()
  const [sortMode, setSortMode, sortLoaded] = useLocalStorage<LuckyBagSortMode>(
    STORAGE_KEYS.LUCKY_BAG_SORT_MODE,
    'unowned',
    { lazyWrite: true, onGet: toSortMode },
  )
  const toggleSkip = useCallback((id: number) => setSkipped([id], !skipped.has(id)), [skipped, setSkipped])
  return {
    loaded: holdingsLoaded && wantedLoaded && skipLoaded && viewLoaded && sortLoaded,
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
