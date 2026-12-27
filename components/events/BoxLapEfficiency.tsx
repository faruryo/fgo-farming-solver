'use client'

import React, { useMemo } from 'react'
import type { EventPlannerEvent } from '../../lib/master-data/types'
import { addBoxSupplyPerRun, type LapPattern } from '../../lib/event-plan'
import {
  EMPTY_SHOP_INPUTS,
  computeShopCurrencyNeeds,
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
import { EventLapEfficiency, type BoxBasis, type BoxLapInput } from './EventLapEfficiency'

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
  /** 周回クエストごとの1周の供給（通常ドロップ＋1周の通貨で開けられる箱の中身）。 */
  patterns: LapPattern[]
  /** 箱の中身を何箱目で数えたか。目標が 0 箱なら無い。 */
  boxBasis?: BoxBasis
  event: EventPlannerEvent
  /** 交換所の品目の atlasId → 素材1個の AP 換算値（通貨が足りないときに買う順を決める）。 */
  shopApPrices?: Readonly<Record<number, number>>
}

/**
 * 箱タブの「周回の効率」。周回クエストごとの1周の供給に、交換所で回数を選んだ品目のうち
 * そのクエストの1周の通貨で買える分を足して採点に渡す。
 * 箱タブで交換所の保存値を読むのはここだけ。箱計画（必要通貨・周回数・AP）は交換所を読まない。
 */
export const BoxLapEfficiency: React.FC<Props> = ({ patterns, boxBasis, event, shopApPrices }) => {
  const { counts, owned, remaining } = useShopLapInputs(event)
  const { shop } = event
  const boxLaps = useMemo<BoxLapInput[]>(() => {
    // 通貨ごとの、選んだ品目を買い切るのに周回で集める量。箱の通貨は箱に使うので数えない。
    const needs = computeShopCurrencyNeeds(shop, counts, owned, remaining).filter(
      ({ costItemId, need }) => need > 0 && costItemId !== event.currency.id,
    )
    return patterns.map(({ questId, name, recommendLv, supply }) => {
      // shortcut: 交換所タブのドロップ増加礼装のボーナスは入れず、箱計画の1周の値で数える。ずれが気になったら交換所の effectiveBonus を渡す
      // shortcut: 通貨ごとに買い切る時期がずれても、全部の通貨が残っている前提の1つの値だけ出す。気になったら通貨ごとに分ける
      let perRun = supply.perRun
      for (const { costItemId, need } of needs) {
        const rate = supply.perRun.get(costItemId) ?? 0
        if (rate <= 0) continue
        const bought = shopSupplyFromFarming(shop, counts, owned, new Map([[costItemId, need]]), shopApPrices ?? {}, remaining)
        // 1周で買い切れるときは残り全部まで（1 未満で割ると選んだ回数より多く数える）。
        if (bought.size > 0) perRun = addBoxSupplyPerRun(perRun, bought, Math.max(1, need / rate))
      }
      const lap = { id: String(questId), name, recommendLv, ap: supply.ap }
      if (perRun === supply.perRun) return { ...lap, supply }
      return { ...lap, supply: { ap: supply.ap, perRun }, afterShop: supply }
    })
  }, [patterns, shop, event.currency.id, counts, owned, remaining, shopApPrices])
  const withShop = shop.some(item => item.kind !== 'svt' && item.costItemId !== event.currency.id)
  return <EventLapEfficiency boxLaps={boxLaps} withShop={withShop} boxBasis={boxBasis} />
}
