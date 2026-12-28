'use client'

import React, { useMemo } from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { EventPlannerEvent } from '../../../lib/master-data/types'
import type {
  ShopCurrencyGroup,
  ShopCurrencyNeed,
} from '../../../lib/event-shop-summary'
import type { ShopCurrencyPlan } from '../../../lib/event-plan'
import type { Result } from '../../../interfaces/api'
import { computeApBudget } from '../../../lib/ap-budget'
import {
  ApBudgetBreakdown,
  ApBudgetInputs,
  useApBudgetProfile,
} from '../ApBudget'
import { toCount, type BonusTarget } from '../DropBonusInputs'
import { Card, Icon, Message, useCurrencyLabel } from './shared'

/**
 * 通貨ごとのカード（通貨は交換所に最初に現れた順）。見出しの下に所持数の入力・選んだ交換の合計・必要量の段、
 * その下に全交換の合計と上限なしの品目の数の段を出す。
 */
const CurrencyNeedCard: React.FC<{
  group: ShopCurrencyGroup
  need: ShopCurrencyNeed | undefined
  ownedCount: number
  onOwnedChange: (costItemId: number, owned: number) => void
}> = ({ group, need, ownedCount, onOwnedChange }) => {
  const { t } = useTranslation('events')
  const label = useCurrencyLabel()
  return (
    <Card className="px-4 py-3 gap-1.5 text-xs">
      <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text)' }}>
        <Icon src={group.costIcon} />
        {label(group)}
      </h3>
      <div className="flex items-center gap-x-4 gap-y-1 flex-wrap" style={{ color: 'var(--text2)' }}>
        <label className="flex items-center gap-1.5">
          <span>{t('event-shop-owned', '所持数')}</span>
          {/* 交換回数の入力欄と同じく、16px のまま 3/4 に縮めて周りの 12px に揃える（iOS Safari の拡大を避ける）。 */}
          <span className="block h-7 w-24">
            <Input
              type="number"
              min={0}
              value={ownedCount}
              onChange={(e) => onOwnedChange(group.costItemId, toCount(e.target.value))}
              aria-label={t('event-shop-owned-label', '{{name}} の所持数', { name: label(group) })}
              className="h-[133.333%] w-[133.333%] origin-top-left scale-75 px-3.5 text-base md:text-base"
            />
          </span>
        </label>
        <span>{t('event-shop-selected-cost', '選んだ交換 {{cost}}', { cost: (need?.selectedCost ?? 0).toLocaleString() })}</span>
        <span className="font-semibold" style={{ color: 'var(--text)' }}>
          {t('event-shop-need', '必要量 {{need}}', { need: (need?.need ?? 0).toLocaleString() })}
        </span>
      </div>
      <div className="flex items-center gap-2 flex-wrap" style={{ color: 'var(--text3)' }}>
        <span>{t('event-shop-total', '全交換 {{total}}', { total: group.totalCost.toLocaleString() })}</span>
        {group.unlimitedCount > 0 && (
          <span>{t('event-shop-unlimited-count', '＋上限なし {{count}} 品目', { count: group.unlimitedCount })}</span>
        )}
      </div>
    </Card>
  )
}

export const CurrencyNeeds: React.FC<{
  groups: ShopCurrencyGroup[]
  needs: ShopCurrencyNeed[]
  owned: ReadonlyMap<number, number>
  onOwnedChange: (costItemId: number, owned: number) => void
}> = ({ groups, needs, owned, onOwnedChange }) => (
  <div data-testid="shop-currency-needs" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
    {groups.map((group) => (
      <CurrencyNeedCard
        key={group.costItemId}
        group={group}
        need={needs.find((n) => n.costItemId === group.costItemId)}
        ownedCount={owned.get(group.costItemId) ?? 0}
        onOwnedChange={onOwnedChange}
      />
    ))}
  </div>
)

/** 周回の内訳の合計を、交換所の上部に1行で出す。 */
export const PlanSummary: React.FC<{ plan: ShopCurrencyPlan }> = ({ plan }) => {
  const { t } = useTranslation('events')
  const text = (() => {
    if (plan.status === 'none')
      return t('event-shop-summary-none', '周回の合計: 不要')
    if (plan.status === 'no-drops')
      return t('event-shop-summary-no-drops', '周回の合計: ドロップの統計なし')
    if (!plan.result)
      return t(
        'event-shop-summary-unfarmable',
        '周回の合計: 周回で集められる通貨なし',
      )
    const total = t(
      'event-shop-summary-total',
      '周回の合計 {{laps}} 周・AP {{ap}}',
      {
        laps: plan.result.total_lap.toLocaleString(),
        ap: plan.result.total_ap.toLocaleString(),
      },
    )
    return plan.unfarmable.length > 0
      ? `${total} ${t('event-shop-summary-partial', '（一部の通貨は周回で集められません）')}`
      : total
  })()
  return (
    <p
      data-testid="shop-plan-summary"
      className="text-sm font-semibold px-4 py-2 rounded-md"
      style={{
        color: 'var(--text)',
        background: 'var(--panel2)',
        border: '1px solid var(--border)',
      }}
    >
      {text}
    </p>
  )
}

const PlanQuestTable: React.FC<{ quests: Result['quests'] }> = ({ quests }) => {
  const { t } = useTranslation('events')
  return (
    <table className="w-full text-xs">
      <thead>
        <tr style={{ color: 'var(--text3)' }}>
          <th className="text-left font-medium py-1">{t('event-shop-plan-col-quest', 'クエスト')}</th>
          <th className="text-right font-medium py-1">{t('event-shop-plan-col-laps', '周回数')}</th>
        </tr>
      </thead>
      <tbody>
        {quests.map((q) => (
          <tr key={q.id} style={{ borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
            <td className="py-1">
              {q.name}
              <span className="ml-1" style={{ color: 'var(--text3)' }}>
                {t('event-shop-plan-ap', 'AP{{ap}}', { ap: q.ap })}
              </span>
            </td>
            <td className="text-right py-1 whitespace-nowrap">
              {t('event-shop-plan-laps', '{{laps}} 周', { laps: q.lap.toLocaleString() })}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const PlanBreakdown: React.FC<{
  result: Result
  needs: ShopCurrencyNeed[]
  nameOf: (id: number) => string
  bonusApplied: boolean
}> = ({ result, needs, nameOf, bonusApplied }) => {
  const { t } = useTranslation('events')
  return (
    <>
      <PlanQuestTable quests={result.quests} />
      <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
        {t('event-shop-plan-total', '合計 {{laps}} 周・AP {{ap}}', {
          laps: result.total_lap.toLocaleString(),
          ap: result.total_ap.toLocaleString(),
        })}
      </p>
      <ul className="flex flex-col gap-1 text-xs" style={{ color: 'var(--text2)' }}>
        {result.items.map((item) => (
          <li key={item.id}>
            {t('event-shop-plan-expected', '{{name}}: 見込み {{expected}}（必要量 {{need}}）', {
              name: nameOf(Number(item.id)),
              expected: item.count.toLocaleString(),
              need: (needs.find((n) => String(n.costItemId) === item.id)?.need ?? 0).toLocaleString(),
            })}
          </li>
        ))}
      </ul>
      <Message>
        {t('event-shop-plan-bonus-note', 'ドロップはイベントのボーナス（ドロップ増加礼装）を含まない統計値です。')}
        {bonusApplied &&
          t('event-shop-plan-bonus-applied', '入れたドロップ増加礼装のボーナス（1ドロップにつき +N）を足して計算しています。')}
      </Message>
    </>
  )
}

export const FarmingPlan: React.FC<{
  plan: ShopCurrencyPlan
  groups: ShopCurrencyGroup[]
  needs: ShopCurrencyNeed[]
  bonusApplied: boolean
}> = ({ plan, groups, needs, bonusApplied }) => {
  const { t } = useTranslation('events')
  const label = useCurrencyLabel()
  const nameOf = (id: number) =>
    label(groups.find((g) => g.costItemId === id) ?? { costItemId: id })

  return (
    <div
      className="rounded-md flex flex-col gap-3 px-4 py-3"
      style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
    >
      <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
        {t('event-shop-plan-title', '周回の内訳')}
      </h3>
      {plan.status === 'none' && (
        <Message>{t('event-shop-plan-none', '周回は不要です。')}</Message>
      )}
      {plan.status === 'no-drops' && (
        <Message>
          {t(
            'event-shop-plan-no-drops',
            'ドロップの統計がまだ無いため、周回を出せません。',
          )}
        </Message>
      )}
      {plan.status === 'planned' && (
        <>
          {plan.unfarmable.length > 0 && (
            <p className="text-xs" style={{ color: 'var(--red)' }}>
              {t(
                'event-shop-plan-unfarmable',
                '{{names}} は周回では集められません。',
                {
                  names: plan.unfarmable.map(nameOf).join('、'),
                },
              )}
            </p>
          )}
          {plan.result && (
            <PlanBreakdown
              result={plan.result}
              needs={needs}
              nameOf={nameOf}
              bonusApplied={bonusApplied}
            />
          )}
        </>
      )}
    </div>
  )
}

/** 周回の合計 AP を回復するのに要る数（箱計画と同じ規則・同じ保存先の値）。 */
export const ShopApBudget: React.FC<{
  totalAp: number
  partial: boolean
  period: { startedAt: number; endedAt: number }
}> = ({ totalAp, partial, period }) => {
  const { t } = useTranslation('events')
  const { maxAp, goldenFruitOwned, loaded } = useApBudgetProfile()
  const apBudget = useMemo(
    () => computeApBudget(totalAp, maxAp, goldenFruitOwned),
    [totalAp, maxAp, goldenFruitOwned],
  )
  return (
    <div data-testid="shop-ap-budget" className="flex flex-col gap-4">
      <div
        className="rounded-md flex flex-col gap-2 px-4 py-3"
        style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
      >
        {loaded ? (
          <ApBudgetBreakdown apBudget={apBudget} period={period} />
        ) : (
          <div aria-busy="true">
            <Skeleton className="h-20 w-full" />
          </div>
        )}
        {partial && (
          <Message>
            {t(
              'event-shop-ap-budget-partial',
              '周回で集められる通貨の分の AP で計算しています。',
            )}
          </Message>
        )}
      </div>
      {loaded ? (
        <ApBudgetInputs />
      ) : (
        <div aria-busy="true">
          <Skeleton className="h-40 w-full" />
        </div>
      )}
    </div>
  )
}

const formatPerRun = (value: number): string => value.toFixed(1)

type FarmingDrops = EventPlannerEvent['farmingNodes'][number]['drops']

const sumPerRun = (drops: FarmingDrops, itemId: number): number =>
  drops.reduce((acc, d) => (d.itemId === itemId ? acc + d.perRun : acc), 0)

/** クエストごとの行（ボーナス込みの値と素の値との差）。通貨もポイントも落ちないクエストは除く。 */
const perRunRows = (
  base: EventPlannerEvent,
  bonused: EventPlannerEvent,
  targets: BonusTarget[],
) => {
  const baseDropsOf = new Map(
    base.farmingNodes.map((node) => [node.questId, node.drops]),
  )
  return bonused.farmingNodes.flatMap((node) => {
    const baseDrops = baseDropsOf.get(node.questId) ?? []
    const cells = targets.map((target) => {
      const value = sumPerRun(node.drops, target.itemId)
      return {
        itemId: target.itemId,
        has: node.drops.some((d) => d.itemId === target.itemId),
        value,
        diff: value - sumPerRun(baseDrops, target.itemId),
      }
    })
    return cells.some((cell) => cell.has) ? [{ node, cells }] : []
  })
}

/** 1周の獲得量の通貨の見出し。スマホ幅では列が枠に収まるよう、通貨名の代わりにアイコンを出す。 */
const PerRunHeading: React.FC<{ target: BonusTarget }> = ({ target }) =>
  target.icon ? (
    <>
      <Image
        src={target.icon}
        alt={target.label}
        title={target.label}
        width={20}
        height={20}
        className="sm:hidden inline-block w-5 h-5 object-contain"
      />
      <span className="hidden sm:inline">{target.label}</span>
    </>
  ) : (
    <>{target.label}</>
  )

/** クエストごとの、通貨とイベントポイントの1周の獲得量（ボーナス込み）。 */
export const PerRunTable: React.FC<{
  base: EventPlannerEvent
  bonused: EventPlannerEvent
  targets: BonusTarget[]
  bonus: ReadonlyMap<number, number>
}> = ({ base, bonused, targets, bonus }) => {
  const { t } = useTranslation('events')
  const rows = perRunRows(base, bonused, targets)
  if (rows.length === 0) return null

  return (
    <div
      data-testid="shop-per-run"
      className="rounded-md flex flex-col gap-2 px-4 py-3 min-w-0"
      style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
    >
      <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
        {t('event-shop-per-run-title', '1周の獲得量')}
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr style={{ color: 'var(--text3)' }}>
              <th className="text-left font-medium py-1 pr-2">{t('event-shop-plan-col-quest', 'クエスト')}</th>
              {targets.map((target) => (
                <th key={target.itemId} className="text-right font-medium py-1 px-1 whitespace-nowrap">
                  <PerRunHeading target={target} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ node, cells }) => (
              <tr key={node.questId} style={{ borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
                <td className="py-1 pr-2">
                  {node.name}
                  <span className="ml-1" style={{ color: 'var(--text3)' }}>
                    {t('event-shop-plan-ap', 'AP{{ap}}', { ap: node.ap })}
                  </span>
                </td>
                {cells.map((cell) => (
                  <td key={cell.itemId} className="text-right py-1 px-1 whitespace-nowrap tabular-nums">
                    {cell.has ? formatPerRun(cell.value) : '-'}
                    {cell.has && (bonus.get(cell.itemId) ?? 0) > 0 && cell.diff > 0 && (
                      <span className="ml-1 text-[10px]" style={{ color: 'var(--text3)' }}>
                        +{formatPerRun(cell.diff)}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
