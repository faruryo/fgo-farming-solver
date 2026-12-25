'use client'

import { useMemo } from 'react'
import type { EventPlannerEvent } from '../../lib/master-data/types'
import {
  EMPTY_SHOP_INPUTS,
  countsFromItemKeys,
  excludeUnwantedCounts,
  pickIdTable,
  readShopSavedInputs,
  remainingFromItemKeys,
  type ShopSavedInputs,
} from '../../lib/event-shop-summary'
import { eventShopInputsKey } from '../../lib/constants/storage-keys'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { useItemWantSetting } from '../../hooks/use-item-want-setting'

/** 交換所タブの保存値（「いらない」を除いた回数・通貨の手持ち・品目の残り）を読むだけの hook。書き込まない。 */
export const useShopLapInputs = (event: EventPlannerEvent) => {
  const { shop } = event
  const [inputs] = useLocalStorage<ShopSavedInputs>(eventShopInputsKey(event.id), EMPTY_SHOP_INPUTS, {
    lazyWrite: true,
    onGet: readShopSavedInputs,
  })
  const { unwanted } = useItemWantSetting()
  const counts = useMemo(
    () => excludeUnwantedCounts(shop, countsFromItemKeys(shop, inputs.counts), unwanted),
    [shop, inputs.counts, unwanted],
  )
  const owned = useMemo(() => pickIdTable(inputs.owned, shop.map(item => item.costItemId)), [shop, inputs.owned])
  const remaining = useMemo(() => remainingFromItemKeys(shop, inputs.remaining), [shop, inputs.remaining])
  return useMemo(() => ({ counts, owned, remaining }), [counts, owned, remaining])
}
