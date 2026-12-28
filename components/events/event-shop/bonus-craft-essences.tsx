'use client'

import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { EventPlannerEvent } from '../../../lib/master-data/types'
import type {
  ShopCurrencyGroup,
  ShopSavedInputs,
} from '../../../lib/event-shop-summary'
import {
  compareBonusCraftEssences,
  selectBonusCraftEssenceRow,
  type BonusCraftEssenceComparison,
  type BonusRarity,
} from '../../../lib/event-plan'
import { DropBonusInputs, type BonusTarget } from '../DropBonusInputs'
import {
  BonusComparisonTable,
  BonusRarityInputs,
  EMPTY_RARITY_VALUES,
  type RarityTarget,
  type RarityValues,
} from '../BonusCraftEssenceInputs'
import { Message, useCurrencyLabel, type ShopSavedState } from './shared'

/** 保存した ☆ の表から、凸・無凸の +N と所持枚数だけを取り出す（無い値は 0）。 */
const rarityValuesOf = (
  table: Readonly<Record<string, number>> | undefined,
): RarityValues => ({
  maxBonus: table?.maxBonus ?? 0,
  baseBonus: table?.baseBonus ?? 0,
  maxOwned: table?.maxOwned ?? 0,
  baseOwned: table?.baseOwned ?? 0,
})

/** ☆ ごとの入力値。データに +N がある ☆ は、保存した +N を使わずデータの値を使う。 */
const rarityValuesFor = (
  mappings: EventPlannerEvent['bonusRarities'],
  saved: ShopSavedInputs['rarity'],
): ReadonlyMap<BonusRarity, RarityValues> => {
  const byRarity = new Map(Object.entries(saved))
  return new Map(
    (mappings ?? []).map((m) => {
      const v = rarityValuesOf(byRarity.get(String(m.rarity)))
      return [
        m.rarity,
        m.bonus ? { ...v, maxBonus: m.bonus.max, baseBonus: m.bonus.base } : v,
      ]
    }),
  )
}

/** ☆ の保存値のうち1つの値だけを書き換える（データに +N がある ☆ でも、変えていない +N は書かない）。 */
const withRarityValue = (
  prev: ShopSavedInputs,
  rarity: BonusRarity,
  key: keyof RarityValues,
  value: number,
): ShopSavedInputs => {
  const table = new Map(Object.entries(prev.rarity)).get(String(rarity))
  return {
    ...prev,
    rarity: { ...prev.rarity, [rarity]: { ...table, [key]: value } },
  }
}

/** ボーナスの欄に並べる通貨と、交換所の通貨に無いイベントポイントの品目。 */
export const useBonusTargets = (
  event: EventPlannerEvent,
  groups: ShopCurrencyGroup[],
  pointItemId: number | undefined,
): BonusTarget[] => {
  const { t } = useTranslation('events')
  const label = useCurrencyLabel()
  const targets: BonusTarget[] = groups.map((group) => ({
    itemId: group.costItemId,
    label: label(group),
    icon: group.costIcon,
  }))
  if (
    pointItemId !== undefined &&
    !targets.some((target) => target.itemId === pointItemId)
  ) {
    const drop = event.farmingNodes
      .flatMap((n) => n.drops)
      .find((d) => d.itemId === pointItemId)
    targets.push({
      itemId: pointItemId,
      label:
        drop?.name ||
        t('event-shop-currency-id', '名前不明のアイテム（ID {{id}}）', {
          id: pointItemId,
        }),
      icon: drop?.icon,
    })
  }
  return targets
}

const NO_COMPARISON: BonusCraftEssenceComparison = { rows: [], unfarmable: [] }

/**
 * ボーナス礼装の ☆ ごとの入力と比較の表の状態。☆ と対応する通貨の +N は選んだ行の編成から求め、
 * 表を出さないときは 0 にする。ほかの品目は通貨ごとの欄の値を使う。
 * 値は交換所の入力（`useShopSavedInputs`）と一緒にイベントごとに端末へ保存する。
 */
const resolveFriendRarity = (
  mappings: EventPlannerEvent['bonusRarities'],
  savedFriend: number | null | undefined,
): BonusRarity | null => {
  const choice =
    savedFriend === null
      ? null
      : mappings?.find((m) => m.rarity === savedFriend)?.rarity
  if (choice !== undefined) return choice
  return (mappings ?? []).reduce<BonusRarity | null>(
    (max, m) => (max === null || m.rarity > max ? m.rarity : max),
    null,
  )
}

export const useBonusCraftEssences = (
  event: EventPlannerEvent,
  currencyNeed: Map<number, number>,
  bonus: ReadonlyMap<number, number>,
  targets: BonusTarget[],
  saved: ShopSavedState,
) => {
  const mappings = event.bonusRarities
  const { inputs, edit, edited } = saved
  const values = useMemo(() => rarityValuesFor(mappings, inputs.rarity), [mappings, inputs.rarity])
  const { selectedTotal } = inputs
  const rarityTargets: RarityTarget[] = useMemo(
    () =>
      (mappings ?? []).map((m) => ({
        rarity: m.rarity,
        currency: targets.find((target) => target.itemId === m.itemId) ?? { itemId: m.itemId, label: `#${m.itemId}` },
        craftEssences: m.craftEssences,
        bonus: m.bonus,
      })),
    [mappings, targets],
  )
  const mappedIds = useMemo(() => new Set((mappings ?? []).map((m) => m.itemId)), [mappings])
  const friendRarity = resolveFriendRarity(mappings, inputs.friendRarity)
  const comparison = useMemo(() => {
    if (!mappings || mappings.length === 0) return NO_COMPARISON
    const otherBonus = new Map([...bonus].filter(([id]) => !mappedIds.has(id)))
    const rarityInputs = mappings.map((m) => ({ ...m, ...(values.get(m.rarity) ?? EMPTY_RARITY_VALUES) }))
    return compareBonusCraftEssences(event, currencyNeed, otherBonus, rarityInputs, friendRarity)
  }, [event, currencyNeed, bonus, mappings, mappedIds, values, friendRarity])

  const row = selectBonusCraftEssenceRow(comparison.rows, selectedTotal)
  if (edited && selectedTotal !== undefined && comparison.rows.length > 0 && row?.total !== selectedTotal) {
    edit((prev) => ({ ...prev, selectedTotal: undefined }))
  }
  const effectiveBonus = useMemo(() => {
    if (row) return row.bonus
    const next = new Map(bonus)
    for (const id of mappedIds) next.set(id, 0)
    return next
  }, [row, bonus, mappedIds])

  return {
    mappings,
    stale: !mappings && event.lotteries.length === 0,
    rarityTargets,
    values,
    setRarityValue: (rarity: BonusRarity, key: keyof RarityValues, value: number) =>
      edit((prev) => withRarityValue(prev, rarity, key, value)),
    friendRarity,
    setFriendRarity: (rarity: BonusRarity | null) => edit((prev) => ({ ...prev, friendRarity: rarity })),
    comparison,
    selectedTotal: row?.total,
    selectRow: (total: number) => edit((prev) => ({ ...prev, selectedTotal: total })),
    effectiveBonus,
    perItemTargets: targets.filter((target) => !mappedIds.has(target.itemId)),
  }
}

/**
 * ☆ ごとの欄・比較の表、または対応を持たないデータであることの1行。
 * 対応が空のとき・ロトのあるイベントで対応を持たないときは何も出さない。
 */
const BonusCraftEssenceSection: React.FC<{
  state: ReturnType<typeof useBonusCraftEssences>
  hasNeed: boolean
  nameOf: (id: number) => string
}> = ({ state, hasNeed, nameOf }) => {
  const { t } = useTranslation('events')
  if (!state.mappings) {
    if (!state.stale) return null
    return (
      <p className="text-xs" style={{ color: 'var(--text3)' }}>
        {t(
          'event-shop-ce-stale',
          'データの更新前のため、礼装の枚数を比べられません。',
        )}
      </p>
    )
  }
  if (state.mappings.length === 0) return null
  const { rows, unfarmable } = state.comparison
  return (
    <>
      <BonusRarityInputs
        targets={state.rarityTargets}
        values={state.values}
        friendRarity={state.friendRarity}
        onChange={state.setRarityValue}
        onFriendChange={state.setFriendRarity}
      />
      {rows.length > 0 && (
        <BonusComparisonTable
          targets={state.rarityTargets}
          values={state.values}
          friendRarity={state.friendRarity}
          rows={rows}
          selectedTotal={state.selectedTotal}
          onSelect={state.selectRow}
        />
      )}
      {rows.length > 0 && unfarmable.length > 0 && (
        <p className="text-xs" style={{ color: 'var(--red)' }}>
          {t(
            'event-shop-ce-unfarmable',
            '{{names}} は周回では集められないため、集められる通貨だけで比べています。',
            {
              names: unfarmable.map(nameOf).join('、'),
            },
          )}
        </p>
      )}
      {!hasNeed && (
        <Message>
          {t(
            'event-shop-ce-no-need',
            '周回で集める通貨が無いため、枚数の比較はありません。',
          )}
        </Message>
      )}
    </>
  )
}

/** 「ドロップ増加礼装」の枠: ☆ ごとの欄・比較の表・☆ と対応しない品目の通貨ごとの欄。 */
export const ShopBonusCard: React.FC<{
  state: ReturnType<typeof useBonusCraftEssences>
  bonus: ReadonlyMap<number, number>
  unappliedLabels: string[]
  hasNeed: boolean
  nameOf: (id: number) => string
  onChange: (itemId: number, value: number) => void
}> = ({ state, bonus, unappliedLabels, hasNeed, nameOf, onChange }) => {
  const { t } = useTranslation('events')
  const hasRarityInputs = !!state.mappings && state.mappings.length > 0
  return (
    <DropBonusInputs
      targets={state.perItemTargets}
      bonus={bonus}
      unappliedLabels={unappliedLabels}
      description={
        hasRarityInputs
          ? t(
              'event-shop-ce-description',
              '手持ちの礼装を入れると、枚数ごとの周回数と AP を比べ、選んだ編成で周回数を計算します',
            )
          : t(
              'event-shop-bonus-description',
              '編成した礼装の 1ドロップにつき +N を入れると、1周の獲得量と周回数がボーナス込みになります',
            )
      }
      onChange={onChange}
    >
      <BonusCraftEssenceSection
        state={state}
        hasNeed={hasNeed}
        nameOf={nameOf}
      />
    </DropBonusInputs>
  )
}
