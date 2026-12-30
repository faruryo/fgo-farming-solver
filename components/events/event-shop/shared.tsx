'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { ExternalLink } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import type { EventShopItem } from '../../../lib/master-data/types'
import {
  rowLimit,
  shopRowEntries,
  type ShopCurrencyGroup,
  type ShopItemStatus,
  type ShopListRow,
  type ShopRemaining,
  type ShopSavedInputs,
} from '../../../lib/event-shop-summary'

export const Icon: React.FC<{ src?: string }> = ({ src }) =>
  src ? (
    <Image
      src={src}
      alt=""
      width={20}
      height={20}
      className="w-5 h-5 object-contain flex-shrink-0"
    />
  ) : null

export const useCurrencyLabel = () => {
  const { t } = useTranslation('events')
  return (group: Pick<ShopCurrencyGroup, 'costItemId' | 'costName'>) =>
    group.costName ||
    t('event-shop-currency-id', '名前不明のアイテム（ID {{id}}）', {
      id: group.costItemId,
    })
}

export type CurrencyRef = Pick<
  ShopCurrencyGroup,
  'costItemId' | 'costName' | 'costIcon'
>

/** 通貨のアイコン（無ければ名前）。アイコンには通貨の名前を代替テキストに付ける。 */
export const CurrencyMark: React.FC<{ currency: CurrencyRef }> = ({
  currency,
}) => {
  const label = useCurrencyLabel()
  return currency.costIcon ? (
    <Image
      src={currency.costIcon}
      alt={label(currency)}
      title={label(currency)}
      width={16}
      height={16}
      className="w-4 h-4 object-contain flex-shrink-0"
    />
  ) : (
    <span className="whitespace-nowrap">{label(currency)}</span>
  )
}

/** 品目ごとの通貨と値（対価・在庫上限）を、通貨のアイコンまたは名前と並べる。 */
const PerCurrencyValues: React.FC<{
  items: EventShopItem[]
  valueOf: (item: EventShopItem) => string
  small?: boolean
}> = ({ items, valueOf, small = false }) => (
  <span
    className={`flex flex-col items-end gap-0.5 ${small ? 'text-[10px]' : ''}`}
  >
    {items.map((item, k) => (
      <span
        key={k}
        className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
      >
        <CurrencyMark currency={item} />
        <span>{valueOf(item)}</span>
      </span>
    ))}
  </span>
)

const NO_REMAINING: ShopRemaining = new Map()

/**
 * 行の上限。残りのある品目は「残り N / 上限 M」（在庫上限の M と残りの N）。
 * まとめた行は効く上限の合計と、通貨ごとの品目の上限（残りのある品目は「残り N / 上限 M」）。
 */
export const LimitCell: React.FC<{
  row: ShopListRow
  remaining?: ShopRemaining
}> = ({ row, remaining = NO_REMAINING }) => {
  const { t } = useTranslation('events')
  const limit = rowLimit(row, remaining)
  const indexOf = new Map(
    shopRowEntries(row).map(({ index, item }) => [item, index]),
  )
  const itemLimit = (item: EventShopItem): string => {
    const index = indexOf.get(item)
    const rest =
      index === undefined || item.limitNum <= 0
        ? undefined
        : remaining.get(index)
    return rest === undefined
      ? item.limitNum.toLocaleString()
      : t('event-shop-limit-remaining', '残り {{remaining}} / 上限 {{limit}}', {
          remaining: rest.toLocaleString(),
          limit: item.limitNum.toLocaleString(),
        })
  }
  const [single] = row.items
  const singleLimit =
    row.items.length === 1 && single ? itemLimit(single) : undefined
  const total =
    limit === undefined
      ? t('event-shop-unlimited', '上限なし')
      : (singleLimit ?? limit.toLocaleString())
  return (
    <>
      <span className="whitespace-nowrap">{total}</span>
      {row.items.length > 1 && (
        <span style={{ color: 'var(--text3)' }}>
          <PerCurrencyValues items={row.items} valueOf={itemLimit} small />
        </span>
      )}
    </>
  )
}

/** 行の対価（通貨のアイコンまたは名前と数。まとめた行は通貨ごと）。 */
export const CostCell: React.FC<{ row: ShopListRow }> = ({ row }) => (
  <PerCurrencyValues
    items={row.items}
    valueOf={(item) => item.costAmount.toLocaleString()}
  />
)

export const Card: React.FC<{
  children: React.ReactNode
  className?: string
  testId?: string
  cardRef?: React.Ref<HTMLDivElement>
}> = ({ children, className = '', testId, cardRef }) => (
  <div
    ref={cardRef}
    data-testid={testId}
    className={`rounded-md flex flex-col ${className}`}
    style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
  >
    {children}
  </div>
)

export const COLUMN_COUNT = 7

/** 育成計画から見た品目の行の表示。育成計画が使えないときは undefined。 */
export interface RowPlan {
  /** 状態なし（QP・見分けられない品目）は undefined。 */
  status?: ShopItemStatus
  /** 不足を求めた周回目的（「素材全体の効率を見る」は training）。 */
  purpose: 'training' | 'reserve'
  /** 在庫上限が無くて回数を入れなかった「欲しい」の計画の対象外の品目。 */
  promptUnlimited: boolean
}

/** 品目名のボタンに付ける、行の key（交換所の配列の添字の先頭）の属性。切り替えのあとのフォーカスの移し先を探す。 */
export const ROW_KEY_ATTR = 'data-shop-row-key'

/**
 * 品目の Atlas Academy DB のページ。アイテムは item id で、礼装は図鑑番号で開く。
 * 種火・フォウくんなど礼装でない svt には品目のページが無い（敵の表示しか無い）ので、図鑑番号の無い svt は undefined。
 */
export const atlasDetailUrl = (
  item: Pick<EventShopItem, 'itemId' | 'kind' | 'collectionNo'>,
): string | undefined => {
  if (item.kind !== 'svt')
    return `https://apps.atlasacademy.io/db/JP/item/${item.itemId}`
  return item.collectionNo === undefined
    ? undefined
    : `https://apps.atlasacademy.io/db/JP/craft-essence/${item.collectionNo}`
}

/** 品目の「アイテム詳細」ボタン（高さ 24px）。行き先が Atlas Academy DB で新しいタブで開くことは aria-label と title で伝える。 */
export const AtlasDetailLink: React.FC<{ name: string; href: string }> = ({
  name,
  href,
}) => {
  const { t } = useTranslation('events')
  const label = t(
    'event-shop-atlas-detail-label',
    '{{name}} のアイテム詳細を Atlas Academy DB で開く（新しいタブ）',
    { name },
  )
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      className={cn(
        buttonVariants({ variant: 'outline', size: 'xs' }),
        'flex-shrink-0',
      )}
    >
      {t('event-shop-atlas-detail', 'アイテム詳細')}
      <ExternalLink aria-hidden="true" />
    </a>
  )
}

/** 畳んだ「いらない品目」の開閉の見出しに付ける属性。 */
export const UNWANTED_SUMMARY_ATTR = 'data-shop-unwanted-summary'

export const rowName = (item: EventShopItem): string =>
  item.name || `#${item.itemId}`

export const Message: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <p className="text-xs" style={{ color: 'var(--text3)' }}>
    {children}
  </p>
)

/**
 * 保存値を読み終えるまでの交換所の表示。操作の欄・品目の一覧・通貨ごとの所持数と必要量のおおよその高さを持たせ、
 * 読み終えた時のずれを小さくする。育成計画の素材の読み込み（`loader`）は待たずに置く。
 */
export const ShopLoadingSkeleton: React.FC<{
  rowCount: number
  loader: React.ReactNode
}> = ({ rowCount, loader }) => (
  <div className="flex flex-col gap-4">
    {loader}
    <div aria-busy="true" className="flex flex-col gap-4">
      <Skeleton className="h-5 w-64" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="w-full" style={{ height: 32 + rowCount * 41 }} />
      <Skeleton className="h-24 w-full" />
    </div>
  </div>
)

/** 保存した入力と、関数形で書き込む setter と、この画面で利用者が値を変えたか。 */
export interface ShopSavedState {
  inputs: ShopSavedInputs
  edit: (update: (prev: ShopSavedInputs) => ShopSavedInputs) => void
  edited: boolean
}
