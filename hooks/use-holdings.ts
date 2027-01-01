'use client'

import { useMemo } from 'react'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'
import { readHoldings } from '../lib/lucky-bag'
import { recordOrEmpty, useLocalStorage } from './use-local-storage'
import { useServantLevels } from './use-servant-levels'

const EMPTY: Record<string, unknown> = {}

/** 手持ちと Lv を端末から読む（書かない） */
export const useHoldings = () => {
  const [material, , materialLoaded] = useLocalStorage<Record<string, unknown>>(STORAGE_KEYS.MATERIAL, EMPTY, {
    lazyWrite: true,
    onGet: recordOrEmpty,
  })
  const { levels, loaded: levelsLoaded } = useServantLevels()
  const holdings = useMemo(() => readHoldings(material, levels), [material, levels])
  return { holdings, levels, loaded: materialLoaded && levelsLoaded }
}
