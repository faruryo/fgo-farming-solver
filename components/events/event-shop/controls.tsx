'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Link } from '../../common/link'
import type { EventShopItem } from '../../../lib/master-data/types'
import {
  allocateShortfallOnly,
  shopItemStatus,
  summarizeShortfall,
  type ShopExchangeCounts,
  type ShopRemaining,
  type ShortfallSummary,
} from '../../../lib/event-shop-summary'
import type { RosterNeed } from '../../../hooks/use-roster-need'
import { useEffectiveShortfall } from '../../../hooks/use-effective-shortfall'
import type { StockItemInfo } from '../../../lib/effective-shortfall'
import type { FarmingPurpose } from '../../../lib/farming-purpose'
import { EventPurposeIndicator } from '../EventPurposeIndicator'
import { useMaterialCatalog } from '../../../hooks/use-material-catalog'
import { materialCatalogItemIds } from '../../../lib/material-catalog'
import { Message, type RowPlan } from './shared'

/** 育成計画の状態か、交換所で埋まる不足の要約を1行で出す。要約の近くに不足を求めた周回目的を出す。 */
const useRosterSummaryText = (purpose: FarmingPurpose, summary?: ShortfallSummary) => {
  const { t } = useTranslation('events')
  const reserve = purpose === 'reserve'
  const counts = summary && { short: summary.shortMaterials, filled: summary.filledMaterials }
  if (counts && counts.short > 0) {
    return reserve
      ? t('event-shop-shortfall-summary-reserve', '不足 {{short}} 素材のうち、交換所で埋まるのは {{filled}} 素材', counts)
      : t('event-shop-shortfall-summary', '育成計画の不足 {{short}} 素材のうち、交換所で埋まるのは {{filled}} 素材', counts)
  }
  return reserve
    ? t('event-shop-shortfall-none-reserve', '交換所に並ぶ素材に、不足はありません')
    : t('event-shop-shortfall-none', '交換所に並ぶ素材に、育成計画の不足はありません')
}

const RosterLine: React.FC<{
  status: RosterNeed['status']
  purpose: FarmingPurpose
  summary?: ShortfallSummary
  catalogFailed: boolean
  onReloadCatalog: () => void
}> = ({ status, purpose, summary, catalogFailed, onReloadCatalog }) => {
  const { t } = useTranslation('events')
  const summaryText = useRosterSummaryText(purpose, summary)
  switch (status) {
    case 'empty':
      return null
    case 'unread':
    case 'loading':
      return <Message>{t('event-shop-roster-loading', '育成計画を読み込み中...')}</Message>
    case 'error':
      return (
        <p className="text-xs" style={{ color: 'var(--red)' }}>
          {t('event-roster-material-error', '育成素材データの一部を取得できませんでした。時間をおいて再読み込みしてください。')}
        </p>
      )
    case 'ready':
      break
    default: {
      const unhandled: never = status
      return unhandled
    }
  }
  return (
    <div data-testid="shop-shortfall-summary" className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {summary && <p className="text-xs" style={{ color: 'var(--text2)' }}>{summaryText}</p>}
        <EventPurposeIndicator purpose={purpose} />
      </div>
      {catalogFailed && (
        <p className="text-xs flex flex-wrap items-center gap-x-2 gap-y-1" style={{ color: 'var(--red)' }}>
          <span>{t('event-shop-catalog-error', '素材の一覧を読み込めず、計画の対象外の品目を見分けられません。')}</span>
          <Button size="sm" variant="outline" onClick={onReloadCatalog}>
            {t('event-shop-catalog-reload', '再読み込み')}
          </Button>
        </p>
      )}
    </div>
  )
}

interface PlanItemIds {
  /** 育成計画で扱う素材の atlasId。読み込み中・失敗なら undefined。 */
  ids?: ReadonlySet<number>
  failed: boolean
  reload: () => void
}

/** 素材カタログを読み、育成計画で扱う素材の集合を親へ渡す。育成計画が使えるときだけ置く。 */
const PlanItemIdsLoader: React.FC<{
  onChange: (value: PlanItemIds | undefined) => void
}> = ({ onChange }) => {
  const { catalog, failed, reload } = useMaterialCatalog()
  const ids = useMemo(
    () => (catalog ? materialCatalogItemIds(catalog.materials) : undefined),
    [catalog],
  )
  useEffect(() => {
    onChange({ ids, failed, reload })
  }, [ids, failed, reload, onChange])
  useEffect(() => () => onChange(undefined), [onChange])
  return null
}

/**
 * 育成計画（サーヴァントとクラススコア）・実所持数・周回目的から、品目の状態と「足りない分だけ」の回数を出す。
 * 育成計画・所持数・周回目的は読むだけ。
 * `unwanted` は「いらない」の品目のキー（`shopWantedKey`）で、「足りない分だけ」はその品目の回数を変えない。
 */
export const useShopRosterPlan = (
  shop: EventShopItem[],
  updateCounts: (update: (prev: ShopExchangeCounts) => ShopExchangeCounts) => void,
  unwanted: ReadonlySet<string>,
  remaining: ShopRemaining,
  items: readonly StockItemInfo[] | undefined,
) => {
  const { roster, possessionLoaded, purpose, effective } = useEffectiveShortfall(items)
  const [planItemIds, setPlanItemIds] = useState<PlanItemIds>()
  const [unlimitedPrompt, setUnlimitedPrompt] = useState<ReadonlySet<number>>(() => new Set())
  const ready = roster.status === 'ready' ? roster : undefined
  const catalogIds = ready ? planItemIds?.ids : undefined
  const statusOf = useMemo(() => {
    if (!effective) return undefined
    const { required, shortfall, unentered } = effective
    return {
      shortfall,
      purpose: effective.purpose,
      of: (item: EventShopItem) => shopItemStatus(item, required, shortfall, catalogIds, unentered),
    }
  }, [effective, catalogIds])
  const allocation = useMemo(
    () => statusOf && allocateShortfallOnly(shop, statusOf.shortfall, statusOf.of, unwanted, undefined, remaining),
    [shop, statusOf, unwanted, remaining],
  )
  const summary = useMemo(() => allocation && summarizeShortfall(allocation), [allocation])
  const planOf = (item: EventShopItem, index: number): RowPlan | undefined =>
    statusOf && allocation
      ? { status: statusOf.of(item), purpose: statusOf.purpose, promptUnlimited: unlimitedPrompt.has(index) }
      : undefined
  return {
    roster,
    purpose,
    loaded: possessionLoaded && roster.status !== 'unread',
    loader: ready ? <PlanItemIdsLoader onChange={setPlanItemIds} /> : null,
    summary,
    catalogFailed: !!ready && !!planItemIds?.failed,
    reloadCatalog: () => planItemIds?.reload(),
    planOf,
    selectShortfall:
      statusOf && allocation
        ? () => {
            updateCounts((prev) =>
              allocateShortfallOnly(shop, statusOf.shortfall, statusOf.of, unwanted, prev, remaining).counts,
            )
            setUnlimitedPrompt(allocation.unlimitedWanted)
          }
        : undefined,
  }
}

/** メニューの1項目。名前の下に説明を1行出す。 */
const MenuAction: React.FC<{
  label: string
  description: string
  onClick?: () => void
}> = ({ label, description, onClick }) => (
  <DropdownMenuItem
    className="flex-col items-start gap-0"
    disabled={!onClick}
    onClick={onClick}
  >
    <span>{label}</span>
    <span className="text-xs text-muted-foreground">{description}</span>
  </DropdownMenuItem>
)

/** 一覧の上の「⋯」のメニュー。全部交換・足りない分だけと、残りがあるときだけ残りを消す。 */
const ShopActionsMenu: React.FC<{
  selectAllLabel: string
  shortfallLabel: string
  onSelectAll: () => void
  onSelectShortfall?: () => void
  rosterEmpty: boolean
  remainingCount: number
  onClearRemaining?: () => void
}> = ({ selectAllLabel, shortfallLabel, onSelectAll, onSelectShortfall, rosterEmpty, remainingCount, onClearRemaining }) => {
  const { t } = useTranslation('events')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon-sm"
            variant="outline"
            className="ml-auto shrink-0"
            aria-label={t('event-shop-more-actions', 'その他の操作')}
          />
        }
      >
        <MoreHorizontal aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1rem)]">
        <MenuAction
          label={selectAllLabel}
          description={t('event-shop-select-all-hint', '欲しい品目を上限まで入れる')}
          onClick={onSelectAll}
        />
        <MenuAction
          label={shortfallLabel}
          description={
            rosterEmpty
              ? t('event-shop-select-priority-disabled', '育成対象を設定すると使えます')
              : t('event-shop-select-priority-hint', '育成に足りない分を入れる')
          }
          onClick={onSelectShortfall}
        />
        {onClearRemaining && (
          <>
            <DropdownMenuSeparator />
            <MenuAction
              label={t('event-shop-clear-remaining', '残りを消す（{{n}} 件）', { n: remainingCount })}
              description={t('event-shop-clear-remaining-hint', '上限を在庫上限に戻す')}
              onClick={onClearRemaining}
            />
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const SelectControls: React.FC<{
  onSelectAll: () => void
  rosterPlan: ReturnType<typeof useShopRosterPlan>
  importEntry: React.ReactNode
  empty: boolean
  remainingCount: number
  onClearRemaining?: () => void
}> = ({ onSelectAll, rosterPlan, importEntry, empty, remainingCount, onClearRemaining }) => {
  const { t } = useTranslation('events')
  const { selectShortfall } = rosterPlan
  const rosterEmpty = rosterPlan.roster.status === 'empty'
  const selectAllLabel = t('event-shop-select-all-currencies', '全部交換')
  const shortfallLabel = t('event-shop-select-priority', '足りない分だけ')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        {importEntry}
        {remainingCount > 0 && (
          <span data-testid="shop-remaining-applied" className="text-[11px]" style={{ color: 'var(--text3)' }}>
            {t('event-shop-remaining-applied', '残り {{n}} 件を反映中', { n: remainingCount })}
          </span>
        )}
        <ShopActionsMenu
          selectAllLabel={selectAllLabel}
          shortfallLabel={shortfallLabel}
          onSelectAll={onSelectAll}
          onSelectShortfall={selectShortfall}
          rosterEmpty={rosterEmpty}
          remainingCount={remainingCount}
          onClearRemaining={onClearRemaining}
        />
      </div>
      {empty && (
        <div data-testid="shop-first-fill" className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text2)' }}>
          <span>{t('event-shop-first-fill', 'まず回数を入れる')}</span>
          <Button size="sm" variant="outline" onClick={onSelectAll}>{selectAllLabel}</Button>
          <Button size="sm" variant="outline" onClick={selectShortfall} disabled={!selectShortfall}>{shortfallLabel}</Button>
          {rosterEmpty && (
            <Link href="/material" className="font-semibold" style={{ color: 'var(--gold)' }}>
              {t('event-shop-roster-link', '育成対象を設定')}
            </Link>
          )}
        </div>
      )}
      <RosterLine
        status={rosterPlan.roster.status}
        purpose={rosterPlan.purpose}
        summary={rosterPlan.summary}
        catalogFailed={rosterPlan.catalogFailed}
        onReloadCatalog={rosterPlan.reloadCatalog}
      />
    </div>
  )
}
