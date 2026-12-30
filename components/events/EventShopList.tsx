'use client'

import React, { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  EventPlannerEvent,
  EventShopItem,
} from '../../lib/master-data/types'
import {
  EMPTY_SHOP_INPUTS,
  buildShopListRows,
  computeShopCurrencyNeeds,
  countsFromItemKeys,
  countsToItemKeys,
  excludeUnwantedCounts,
  groupShopByCurrency,
  pickIdTable,
  readShopSavedInputs,
  remainingFromItemKeys,
  selectAllCurrenciesUpToLimit,
  shopRowEntries,
  shopWantedKey,
  splitRowCount,
  withRemainingValues,
  type ShopCurrencyGroup,
  type ShopExchangeCounts,
  type ShopListRow,
  type ShopRemaining,
  type ShopSavedInputs,
} from '../../lib/event-shop-summary'
import { useLocalStorage } from '../../hooks/use-local-storage'
import type { StockItemInfo } from '../../lib/effective-shortfall'
import { useItemWantSetting } from '../../hooks/use-item-want-setting'
import { eventShopInputsKey } from '../../lib/constants/storage-keys'
import { applyDropBonus, planShopCurrencies } from '../../lib/event-plan'
import {
  ShopScreenshotImport,
  type ShopImportValues,
} from './ShopScreenshotImport'
import {
  ShopBonusCard,
  useBonusCraftEssences,
  useBonusTargets,
} from './event-shop/bonus-craft-essences'
import { SelectControls, useShopRosterPlan } from './event-shop/controls'
import {
  CurrencyNeeds,
  FarmingPlan,
  PerRunTable,
  PlanSummary,
  ShopApBudget,
} from './event-shop/farming-plan'
import {
  AtlasDetailLink,
  atlasDetailUrl,
  Card,
  CostCell,
  Icon,
  LimitCell,
  rowName,
  ShopLoadingSkeleton,
  type RowPlan,
  type ShopSavedState,
} from './event-shop/shared'
import { ShopTable } from './event-shop/shop-table'

export { atlasDetailUrl }

const NO_AP_PRICES: Readonly<Record<number, number>> = {}

/**
 * 交換所の品目を交換所の順の1つの一覧に並べるだけの表示。回数の入力や周回の計算はしない。
 * 複数の通貨で交換できる品目は周回計算の一覧と同じ規則で1行にまとめ、在庫上限の合計と通貨ごとの在庫上限・対価を出す。
 */
export const EventShopCatalog: React.FC<{ shop: EventShopItem[] }> = ({ shop }) => {
  const { t } = useTranslation('events')
  const rows = useMemo(() => buildShopListRows(shop), [shop])
  return (
    <Card testId="shop-item-list">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="whitespace-nowrap" style={{ color: 'var(--text3)' }}>
              <th className="text-left font-medium pl-3 pr-1 py-1.5">{t('event-shop-col-item', '品目')}</th>
              <th className="text-right font-medium px-1 py-1.5">{t('event-shop-col-qty', '個数')}</th>
              <th className="text-right font-medium px-1 py-1.5">{t('event-shop-col-limit', '上限')}</th>
              <th className="text-right font-medium pl-1 pr-3 py-1.5">{t('event-shop-col-cost', '対価')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const [first] = row.items
              if (!first) return null
              const detailUrl = atlasDetailUrl(first)
              return (
                <tr key={row.indices[0]} style={{ borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
                  <td className="pl-3 pr-1 py-1.5">
                    <span className="flex items-center gap-1.5">
                      <Icon src={first.icon} />
                      <span>{rowName(first)}</span>
                      {detailUrl !== undefined && <AtlasDetailLink name={rowName(first)} href={detailUrl} />}
                    </span>
                  </td>
                  <td className="text-right px-1 py-1.5 whitespace-nowrap">×{first.qty.toLocaleString()}</td>
                  <td className="text-right px-1 py-1.5"><LimitCell row={row} /></td>
                  <td className="text-right pl-1 pr-3 py-1.5"><CostCell row={row} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** 交換所の入力をイベントごとに端末へ保存して読む。保存値との競合で入れた値が消えないよう、書き込みはすべて関数形で行う。 */
const useShopSavedInputs = (
  event: EventPlannerEvent,
  groups: ShopCurrencyGroup[],
  pointItemId: number | undefined,
) => {
  const { shop } = event
  const [inputs, setInputs, loaded] = useLocalStorage<ShopSavedInputs>(
    eventShopInputsKey(event.id),
    EMPTY_SHOP_INPUTS,
    {
      lazyWrite: true,
      onGet: readShopSavedInputs,
    },
  )
  const [edited, setEdited] = useState(false)
  const edit = useCallback(
    (update: (prev: ShopSavedInputs) => ShopSavedInputs) => {
      setEdited(true)
      setInputs(update)
    },
    [setInputs],
  )
  const counts = useMemo(
    () => countsFromItemKeys(shop, inputs.counts),
    [shop, inputs.counts],
  )
  const owned = useMemo(
    () =>
      pickIdTable(
        inputs.owned,
        groups.map((g) => g.costItemId),
      ),
    [inputs.owned, groups],
  )
  const bonus = useMemo(
    () =>
      pickIdTable(inputs.bonus, [
        ...groups.map((g) => g.costItemId),
        ...(pointItemId === undefined ? [] : [pointItemId]),
      ]),
    [inputs.bonus, groups, pointItemId],
  )
  const updateCounts = useCallback(
    (update: (prev: ShopExchangeCounts) => ShopExchangeCounts) =>
      edit((prev) => ({
        ...prev,
        counts: countsToItemKeys(
          shop,
          update(countsFromItemKeys(shop, prev.counts)),
        ),
      })),
    [shop, edit],
  )
  const setOwned = (id: number, value: number) =>
    edit((prev) => ({ ...prev, owned: { ...prev.owned, [id]: value } }))
  const setBonus = (id: number, value: number) =>
    edit((prev) => ({ ...prev, bonus: { ...prev.bonus, [id]: value } }))
  const saved: ShopSavedState = { inputs, edit, edited }
  return { counts, owned, bonus, updateCounts, setOwned, setBonus, saved, loaded }
}

/**
 * 品目ごとの残りの保存値の読み書き（取り込みの確定・ポップアップでの手直し・まとめて消す）。
 * 残りは保存した交換回数を書き換えない（交換回数は表示と計算でだけ効く上限で切り詰める）。
 */
const useShopRemaining = (
  shop: EventShopItem[],
  { inputs, edit }: ShopSavedState,
) => {
  const remaining = useMemo(
    () => remainingFromItemKeys(shop, inputs.remaining),
    [shop, inputs.remaining],
  )
  /** 品目ごとの残りを書き換える（undefined は残りを除く）。ほかの品目の残りと、交換回数などは変えない。 */
  const updateRemaining = (values: ReadonlyMap<number, number | undefined>) =>
    edit((prev) => ({
      ...prev,
      remaining: withRemainingValues(shop, prev.remaining, values),
    }))
  return {
    remaining,
    setRemaining: (index: number, value: number | undefined) =>
      updateRemaining(new Map([[index, value]])),
    /** 残りのある品目が無ければ undefined（押せない）。 */
    clearRemaining:
      remaining.size > 0
        ? () => edit((prev) => ({ ...prev, remaining: {} }))
        : undefined,
    /** 取り込みの確定。入れた品目の残りと入れた通貨の所持数だけを書き換える。 */
    applyImport: (values: ShopImportValues) => {
      if (values.remaining.size > 0) updateRemaining(values.remaining)
      if (values.owned.size > 0)
        edit((prev) => ({
          ...prev,
          owned: { ...prev.owned, ...Object.fromEntries(values.owned) },
        }))
    },
  }
}

/**
 * 交換所の品目の一覧の行と、行ごとの育成計画の表示・回数の入れ方。
 * 行は「欲しい」の行と「いらない」の行に分ける（まとめた行は品目が同じなので最初の品目の設定を使う）。
 * まとめた行は最初の品目の表示を使う。
 * 行に入れた回数は品目ごとの回数に分け直し、ほかの行の回数は変えない。
 */
const useShopListRows = (
  shop: EventShopItem[],
  itemPlanOf: (item: EventShopItem, index: number) => RowPlan | undefined,
  updateCounts: (
    update: (prev: ShopExchangeCounts) => ShopExchangeCounts,
  ) => void,
  {
    unwanted,
    setWanted,
  }: Pick<ReturnType<typeof useItemWantSetting>, 'unwanted' | 'setWanted'>,
  remaining: ShopRemaining,
) => {
  const rows = useMemo(() => buildShopListRows(shop), [shop])
  const { wantedRows, unwantedRows } = useMemo(() => {
    const isUnwanted = (row: ShopListRow) =>
      row.items.some((item) => unwanted.has(shopWantedKey(item)))
    return {
      wantedRows: rows.filter((row) => !isUnwanted(row)),
      unwantedRows: rows.filter(isUnwanted),
    }
  }, [rows, unwanted])
  const planOf = (row: ShopListRow): RowPlan | undefined => {
    const plans = shopRowEntries(row).map(({ index, item }) =>
      itemPlanOf(item, index),
    )
    const [first] = plans
    if (!first) return undefined
    return {
      ...first,
      promptUnlimited: plans.some((p) => p?.promptUnlimited),
    }
  }
  const setRowCount = (row: ShopListRow, count: number) =>
    updateCounts((prev) => {
      const next = new Map(prev)
      for (const [index, n] of splitRowCount(row, count, remaining))
        next.set(index, n)
      return next
    })
  /** 行の品目の設定を変える（まとめた行は品目が同じなので1つ）。 */
  const setRowWanted = (row: ShopListRow, wanted: boolean) => {
    const [first] = row.items
    if (first) setWanted(shopWantedKey(first), wanted)
  }
  return { rows, wantedRows, unwantedRows, planOf, setRowCount, setRowWanted }
}

/**
 * 交換所の品目を1つの一覧に並べて回数を選ばせ（複数の通貨で交換できる品目は1行にまとめる）、
 * 通貨ごとの必要量と、それを満たす周回の内訳を出す。
 * 選んだ回数と所持数とドロップ増加礼装のボーナス（☆ ごとの欄・フレンドの ☆・比較の表で選んだ行を含む）は
 * イベントごとに端末へ保存する（開いただけでは書かない）。
 * 「いらない」の品目の回数は保存値に残したまま、必要量・周回・AP 予算・ボーナス礼装の比較に入れない。
 * 保存のキーがイベントで変わるため、呼び出し側はイベントごとに作り直すこと（`key={event.id}`）。
 */
const useEventShopState = (
  event: EventPlannerEvent,
  pointItemId: number | undefined,
  items: readonly StockItemInfo[] | undefined,
) => {
  const { shop } = event
  const currencyGroups = useMemo(() => groupShopByCurrency(shop), [shop])
  const savedInputs = useShopSavedInputs(event, currencyGroups, pointItemId)
  const { counts, owned, bonus, updateCounts, setOwned, setBonus, saved, loaded } = savedInputs
  const shopRemaining = useShopRemaining(shop, saved)
  const { remaining } = shopRemaining
  const groups = useMemo(() => groupShopByCurrency(shop, remaining), [shop, remaining])
  const want = useItemWantSetting()
  const { unwanted } = want
  const needs = useMemo(
    () => computeShopCurrencyNeeds(shop, excludeUnwantedCounts(shop, counts, unwanted), owned, remaining),
    [shop, counts, unwanted, owned, remaining],
  )
  const currencyNeed = useMemo(() => new Map(needs.map((n) => [n.costItemId, n.need])), [needs])
  const targets = useBonusTargets(event, groups, pointItemId)
  const craftEssences = useBonusCraftEssences(event, currencyNeed, bonus, targets, saved)
  const { effectiveBonus } = craftEssences
  const bonused = useMemo(() => applyDropBonus(event, new Map(effectiveBonus)), [event, effectiveBonus])
  const plan = useMemo(() => planShopCurrencies(bonused.event, currencyNeed), [bonused, currencyNeed])
  const rosterPlan = useShopRosterPlan(shop, updateCounts, unwanted, remaining, items)
  const list = useShopListRows(shop, rosterPlan.planOf, updateCounts, want, remaining)
  return {
    counts, owned, bonus, updateCounts, setOwned, setBonus, loaded, shopRemaining, remaining,
    groups, want, unwanted, needs, currencyNeed, targets, craftEssences, effectiveBonus, bonused, plan, rosterPlan, list,
  }
}

export const EventShopList: React.FC<{
  event: EventPlannerEvent
  apPrices?: Readonly<Record<number, number>>
  pointItemId?: number
  items?: readonly StockItemInfo[]
}> = ({ event, apPrices = NO_AP_PRICES, pointItemId, items }) => {
  const { shop } = event
  const s = useEventShopState(event, pointItemId, items)
  const labelOf = (id: number) => s.targets.find((target) => target.itemId === id)?.label ?? `#${id}`
  const bonusApplied = [...s.effectiveBonus.values()].some((n) => n > 0)

  if (!s.loaded || !s.rosterPlan.loaded || !s.want.loaded) {
    return <ShopLoadingSkeleton rowCount={s.list.rows.length} loader={s.rosterPlan.loader} />
  }

  return (
    <div className="flex flex-col gap-4">
      {s.rosterPlan.loader}
      <PlanSummary plan={s.plan} />
      <SelectControls
        onSelectAll={() => s.updateCounts((prev) => selectAllCurrenciesUpToLimit(shop, prev, s.unwanted, s.remaining))}
        rosterPlan={s.rosterPlan}
        importEntry={
          <ShopScreenshotImport shop={shop} remaining={s.remaining} owned={s.owned} onConfirm={s.shopRemaining.applyImport} />
        }
        empty={[...s.counts.values()].every((n) => n === 0)}
        remainingCount={s.remaining.size}
        onClearRemaining={s.shopRemaining.clearRemaining}
      />
      <ShopTable list={s.list} apPrices={apPrices} counts={s.counts} remaining={s.remaining} onRemainingChange={s.shopRemaining.setRemaining} />
      <CurrencyNeeds groups={s.groups} needs={s.needs} owned={s.owned} onOwnedChange={s.setOwned} />
      <ShopBonusCard
        state={s.craftEssences}
        bonus={s.bonus}
        unappliedLabels={s.bonused.unapplied.map(labelOf)}
        hasNeed={[...s.currencyNeed.values()].some((n) => n > 0)}
        nameOf={labelOf}
        onChange={s.setBonus}
      />
      <PerRunTable base={event} bonused={s.bonused.event} targets={s.targets} bonus={s.effectiveBonus} />
      <FarmingPlan plan={s.plan} groups={s.groups} needs={s.needs} bonusApplied={bonusApplied} />
      {s.plan.status === 'planned' && s.plan.result && s.plan.result.total_ap > 0 && (
        <ShopApBudget totalAp={s.plan.result.total_ap} partial={s.plan.unfarmable.length > 0} period={event} />
      )}
    </div>
  )
}
