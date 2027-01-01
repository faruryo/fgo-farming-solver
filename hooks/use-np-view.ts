'use client'

import { useCallback } from 'react'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'
import { DEFAULT_NP_VIEW, readNpView, type NpView } from '../lib/np-top3'
import { useLocalStorage } from './use-local-storage'

/** 宝具の比べ方を端末から読み書きする。開いただけでは書かない */
export const useNpView = () => {
  const [view, setStored, loaded] = useLocalStorage<NpView>(STORAGE_KEYS.LUCKY_BAG_NP_VIEW, DEFAULT_NP_VIEW, {
    lazyWrite: true,
    onGet: readNpView,
  })
  const setView = useCallback((next: NpView) => setStored(prev => ({ ...prev, ...next })), [setStored])
  return { view, setView, loaded }
}
