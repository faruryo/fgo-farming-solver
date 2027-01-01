'use client'

import { useCallback, useMemo } from 'react'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'
import { recordOrEmpty, useLocalStorage } from './use-local-storage'

const EMPTY: Record<string, unknown> = {}

/**
 * 召喚で「ほしい」と印を付けたサーヴァントを端末から読み書きする。
 * 開いただけでは書かず、書き込みは前の値に重ねる関数形で行う（マウント時の読み込みと競合して印が消えないように）。
 */
export const useGachaWanted = () => {
  const [stored, setStored, loaded] = useLocalStorage<Record<string, unknown>>(STORAGE_KEYS.GACHA_WANTED, EMPTY, {
    lazyWrite: true,
    onGet: recordOrEmpty,
  })
  const wanted = useMemo<ReadonlySet<number>>(
    () => new Set(Object.entries(stored).filter(([, v]) => v === true).map(([id]) => Number(id))),
    [stored],
  )
  /** 渡したサーヴァントの印だけを付け外しする（別のタブで付けた印は残す） */
  const setWanted = useCallback(
    (ids: Iterable<number>, on: boolean) =>
      setStored(prev => {
        const next = new Map(Object.entries(prev))
        for (const id of ids) {
          if (on) next.set(String(id), true)
          else next.delete(String(id))
        }
        return Object.fromEntries(next)
      }),
    [setStored],
  )
  return { wanted, setWanted, loaded }
}
