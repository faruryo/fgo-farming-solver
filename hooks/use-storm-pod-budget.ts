'use client'

import { useCallback } from 'react'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'
import { parseStoredMaxPods } from '../lib/farming/storm-pod'
import { useLocalStorage } from './use-local-storage'

/**
 * ストーム・ポッド上限 (`farming/maxPods`) の共有状態・永続化フック。
 * `/farming` と `/material/result` の双方から読み書きし、`ls-sync` / `storage` で同期する。
 */
export const useStormPodBudget = () => {
  const [maxPods, setStoredMaxPods] = useLocalStorage<number | null>(
    STORAGE_KEYS.FARMING_MAX_PODS,
    null,
    {
      onGet: parseStoredMaxPods,
      lazyWrite: true,
    },
  )

  const setMaxPods = useCallback(
    (next: number | null) => {
      setStoredMaxPods(parseStoredMaxPods(next))
    },
    [setStoredMaxPods],
  )

  return { maxPods, setMaxPods }
}
