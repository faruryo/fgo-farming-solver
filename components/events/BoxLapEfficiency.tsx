'use client'

import React, { useMemo } from 'react'
import type { EventPlannerEvent } from '../../lib/master-data/types'
import { addBoxSupplyPerRun, type LapPattern } from '../../lib/event-plan'
import {
  EMPTY_SHOP_INPUTS,
  countsFromItemKeys,
  excludeUnwantedCounts,
  pickIdTable,
  readShopSavedInputs,
  remainingFromItemKeys,
  shopSupplyFromFarming,
  type ShopSavedInputs,
} from '../../lib/event-shop-summary'
import { eventShopInputsKey } from '../../lib/constants/storage-keys'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { useItemWantSetting } from '../../hooks/use-item-want-setting'
import { EventLapEfficiency, type BoxLapInput } from './EventLapEfficiency'

/** 交換所タブの保存値（「いらない」を除いた回数・通貨の手持ち・品目の残り）を読むだけの hook。書き込まない。 */
const useShopLapInputs = (event: EventPlannerEvent) => {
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

interface Props {
  /** 周回クエストごとの周回数と1周の供給（通常ドロップ＋箱の中身）。 */
  patterns: LapPattern[]
  event: EventPlannerEvent
  /** 交換所の品目の atlasId → 素材1個の AP 換算値（通貨が足りないときに買う順を決める）。 */
  shopApPrices?: Readonly<Record<number, number>>
}

/**
 * 箱タブの「周回の効率」。周回クエストごとの1周の供給に、交換所で回数を選んだ品目のうち
 * そのクエストの周回数で貯まる通貨で買える分を足して採点に渡す。
 * 箱タブで交換所の保存値を読むのはここだけ。箱計画（必要通貨・周回数・AP）は交換所を読まない。
 */
export const BoxLapEfficiency: React.FC<Props> = ({ patterns, event, shopApPrices }) => {
  const { counts, owned, remaining } = useShopLapInputs(event)
  const { shop } = event
  // 箱の通貨は箱に使うので、交換所の対価が箱の通貨でも周回で貯まる分に数えない。
  const costIds = useMemo(
    () => shop.map(item => item.costItemId).filter(id => id !== event.currency.id),
    [shop, event.currency.id],
  )
  const boxLaps = useMemo<BoxLapInput[]>(
    () =>
      patterns.map(({ questId, name, recommendLv, laps, supply }) => {
        // shortcut: 交換所タブのドロップ増加礼装のボーナスは入れず、箱計画の1周の値で数える。ずれが気になったら交換所の effectiveBonus を渡す
        const earned = new Map(costIds.map(id => [id, (supply.perRun.get(id) ?? 0) * laps]))
        const bought = shopSupplyFromFarming(shop, counts, owned, earned, shopApPrices ?? {}, remaining)
        const lap = { id: String(questId), name, recommendLv, ap: supply.ap }
        if (![...bought.values()].some(n => n > 0)) return { ...lap, supply }
        // 手持ちで払う分は除いてあるので、割合は 1。
        const perRun = addBoxSupplyPerRun(supply.perRun, bought, laps, 1)
        return { ...lap, supply: { ap: supply.ap, perRun }, afterShop: supply }
      }),
    [patterns, shop, costIds, counts, owned, remaining, shopApPrices],
  )
  const withShop = shop.some(item => item.kind !== 'svt' && item.costItemId !== event.currency.id)
  return <EventLapEfficiency boxLaps={boxLaps} withShop={withShop} />
}
