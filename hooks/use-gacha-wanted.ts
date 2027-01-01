'use client'

import { useCallback, useMemo } from 'react'
import { STORAGE_KEYS, type StorageKey } from '../lib/constants/storage-keys'
import { recordOrEmpty, useLocalStorage } from './use-local-storage'

const EMPTY: Record<string, unknown> = {}

type SetMarks = (ids: Iterable<number>, on: boolean) => void

/**
 * サーヴァントに付ける印（ID → true の表）を端末から読み書きする。
 * 開いただけでは書かず、書き込みは前の値に重ねる関数形で行う（マウント時の読み込みと競合して印が消えないように）。
 */
const useIdMarks = (key: StorageKey) => {
  const [stored, setStored, loaded] = useLocalStorage<Record<string, unknown>>(key, EMPTY, {
    lazyWrite: true,
    onGet: recordOrEmpty,
  })
  const ids = useMemo<ReadonlySet<number>>(
    () => new Set(Object.entries(stored).filter(([, v]) => v === true).map(([id]) => Number(id))),
    [stored],
  )
  /** 渡したサーヴァントの印だけを付け外しする（別のタブで付けた印は残す） */
  const setMarks = useCallback<SetMarks>(
    (targets, on) => {
      const keys = [...targets].map(String)
      setStored(prev => {
        const next = new Map(Object.entries(prev))
        // 外す印が無ければ何も書かない
        if (!on && !keys.some(k => next.has(k))) return prev
        for (const k of keys) {
          if (on) next.set(k, true)
          else next.delete(k)
        }
        return Object.fromEntries(next)
      })
    },
    [setStored],
  )
  return { ids, setMarks, loaded }
}

/** 「ほしい」と「重ねなくていい」は同時に付けない。片方を付けるときは、もう片方を外す */
const useExclusiveMarks = (key: StorageKey, otherKey: StorageKey) => {
  const own = useIdMarks(key)
  const other = useIdMarks(otherKey)
  const setOwn = own.setMarks
  const setOther = other.setMarks
  const set = useCallback<SetMarks>(
    (targets, on) => {
      const ids = [...targets]
      if (on) setOther(ids, false)
      setOwn(ids, on)
    },
    [setOwn, setOther],
  )
  return { ids: own.ids, set, loaded: own.loaded && other.loaded }
}

/** 召喚で「ほしい」と印を付けたサーヴァント */
export const useGachaWanted = () => {
  const { ids, set, loaded } = useExclusiveMarks(STORAGE_KEYS.GACHA_WANTED, STORAGE_KEYS.LUCKY_BAG_NP_SKIP)
  return { wanted: ids, setWanted: set, loaded }
}

/** 「重ねなくていい」と印を付けたサーヴァント */
export const useNpSkip = () => {
  const { ids, set, loaded } = useExclusiveMarks(STORAGE_KEYS.LUCKY_BAG_NP_SKIP, STORAGE_KEYS.GACHA_WANTED)
  return { skipped: ids, setSkipped: set, loaded }
}
