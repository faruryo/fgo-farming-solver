'use client'

import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { ItemWantToggle } from '../../common/item-want-toggle'
import type { EventShopItem } from '../../../lib/master-data/types'
import {
  formatEfficiency,
  normalizeRemainingInput,
  rowCountOf,
  rowLimit,
  shopRowEntries,
  type ShopExchangeCounts,
  type ShopListRow,
  type ShopRemaining,
} from '../../../lib/event-shop-summary'
import { toCount } from '../DropBonusInputs'
import {
  AtlasDetailLink,
  atlasDetailUrl,
  CostCell,
  CurrencyMark,
  Icon,
  LimitCell,
  ROW_KEY_ATTR,
  rowName,
  useCurrencyLabel,
  type RowPlan,
} from './shared'

/** 品目名のポップアップの残りの入力に渡す、行の品目（交換所の配列の添字）と今の残り。 */
interface RemainingField {
  index: number
  item: EventShopItem
  value?: number
}

/** 行の品目のうち、在庫上限のある品目の残りの入力の値（在庫上限の無い品目には残りが無い）。 */
const remainingFieldsOf = (
  row: ShopListRow,
  remaining: ShopRemaining,
): RemainingField[] =>
  shopRowEntries(row)
    .filter(({ item }) => item.limitNum > 0)
    .map(({ index, item }) => ({ index, item, value: remaining.get(index) }))

/**
 * 1品目の残りの入力。空にすると残りを除き、入れた値は小数を切り捨て、在庫上限で頭打ちにして保存する。
 * 負の数など残りにならない値は保存しない。入力中は打った文字のまま出し、離れると保存した値に戻す。
 */
const RemainingInput: React.FC<{
  label: string
  field: RemainingField
  onChange: (index: number, value: number | undefined) => void
}> = ({ label, field, onChange }) => {
  const [draft, setDraft] = useState<string>()
  return (
    <span className="block h-7 w-16">
      <Input
        type="number"
        min={0}
        max={field.item.limitNum}
        value={draft ?? (field.value === undefined ? '' : String(field.value))}
        onChange={(e) => {
          const raw = e.target.value
          setDraft(raw)
          if (raw.trim() === '') {
            // 「-」だけなど数として読めない途中の入力も '' になる。空にしたときだけ残りを除く
            if (!e.target.validity.badInput) onChange(field.index, undefined)
            return
          }
          const value = normalizeRemainingInput(field.item, Number(raw))
          if (value !== undefined) onChange(field.index, value)
        }}
        onBlur={() => setDraft(undefined)}
        aria-label={label}
        className="h-[133.333%] w-[133.333%] origin-top-left scale-75 px-2 text-base md:text-base"
      />
    </span>
  )
}

/** 品目名のポップアップの残りの入力。まとめた行は通貨ごとに、通貨のアイコンと名前を付けて並べる。 */
const RemainingInputs: React.FC<{
  name: string
  fields: RemainingField[]
  merged: boolean
  onChange: (index: number, value: number | undefined) => void
}> = ({ name, fields, merged, onChange }) => {
  const { t } = useTranslation('events')
  const label = useCurrencyLabel()
  return (
    <div
      className="flex flex-col gap-1 text-xs"
      style={{ color: 'var(--text2)' }}
    >
      <span className="font-medium">
        {t('event-shop-remaining-title', 'ゲームの交換所の「残り」')}
      </span>
      {fields.map((field) => (
        <label key={field.index} className="flex items-center gap-1.5">
          {merged && (
            <span className="inline-flex items-center gap-1 min-w-[6em]">
              <CurrencyMark currency={field.item} />
              {field.item.costIcon && <span>{label(field.item)}</span>}
            </span>
          )}
          <RemainingInput
            label={
              merged
                ? t(
                    'event-shop-remaining-currency-label',
                    '{{name}}（{{currency}}）の残り',
                    {
                      name,
                      currency: label(field.item),
                    },
                  )
                : t('event-shop-remaining-label', '{{name}} の残り', { name })
            }
            field={field}
            onChange={onChange}
          />
          <span style={{ color: 'var(--text3)' }}>
            {t('event-shop-remaining-limit', '/ 上限 {{limit}}', {
              limit: field.item.limitNum.toLocaleString(),
            })}
          </span>
        </label>
      ))}
    </div>
  )
}

/**
 * 品目名を押すと、その品目の「欲しい」と「いらない」を選べるポップアップを出す。選ぶとすぐに設定を変えて閉じる。
 * 呼び出し側へは、選んだ値とキーボードで選んだか（click の detail が 0）を渡す。
 * Atlas Academy DB にページがある品目（detailUrl を渡したもの）は、そのページを開く「アイテム詳細」ボタンも出す。
 * 在庫上限のある品目は残りの入力も出す（まとめた行は通貨ごと）。残りを変えてもポップアップは閉じない。
 */
export const ItemWantPopover: React.FC<{
  row: ShopListRow
  wanted: boolean
  remaining: ShopRemaining
  onChange: (row: ShopListRow, wanted: boolean, viaKeyboard: boolean) => void
  onRemainingChange: (index: number, value: number | undefined) => void
}> = ({ row, wanted, remaining, onChange, onRemainingChange }) => {
  const [open, setOpen] = useState(false)
  const [first] = row.items
  if (!first) return null
  const name = rowName(first)
  const rowKey = row.indices[0]
  const detailUrl = atlasDetailUrl(first)
  const fields = remainingFieldsOf(row, remaining)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            {...{ [ROW_KEY_ATTR]: rowKey }}
            className="text-left underline decoration-dotted underline-offset-2 cursor-pointer"
            style={{ textDecorationColor: 'var(--text3)' }}
          />
        }
      >
        {name}
      </PopoverTrigger>
      {/* items-start: 縦並びの既定の stretch でトグルの枠がポップアップ幅まで伸び、「いらない」の右が空くのを防ぐ */}
      <PopoverContent align="start" className="w-auto items-start p-2">
        <ItemWantToggle
          name={name}
          wanted={wanted}
          onChange={(value, event) => {
            onChange(row, value, event.detail === 0)
            setOpen(false)
          }}
        />
        {detailUrl !== undefined && (
          <AtlasDetailLink name={name} href={detailUrl} />
        )}
        {fields.length > 0 && (
          <RemainingInputs
            name={name}
            fields={fields}
            merged={row.items.length > 1}
            onChange={onRemainingChange}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

const RowPlanLabel: React.FC<{ plan: RowPlan; count: number }> = ({
  plan,
  count,
}) => {
  const { t } = useTranslation('events')
  const { status } = plan
  if (!status) return null
  return (
    <span className="flex items-center gap-x-2 gap-y-1 flex-wrap text-[11px] mt-0.5">
      {/* 375px で品目の列を押し広げないよう折り返しを許す。数と「個」の間は NBSP で、「個」だけが次の行に残らない。 */}
      <span>
        {status.kind === 'short' && (
          <span style={{ color: 'var(--text)' }}>
            {plan.purpose === 'reserve'
              ? t('event-shop-status-short-reserve', 'あと {{n}}\u00a0個', {
                  n: status.shortfall.toLocaleString(),
                })
              : t('event-shop-status-short', '育成にあと {{n}}\u00a0個', {
                  n: status.shortfall.toLocaleString(),
                })}
          </span>
        )}
        {status.kind === 'enough' && (
          <span>{t('event-shop-status-enough', '足りている（交換不要）')}</span>
        )}
        {status.kind === 'unused' && (
          <span>{t('event-shop-status-unused', '使わない')}</span>
        )}
        {status.kind === 'unentered' && (
          <span>{t('event-shop-status-unentered', '所持数が未入力')}</span>
        )}
        {status.kind === 'outside' && (
          <span style={{ color: 'var(--text3)' }}>
            {t('event-shop-status-outside', '計画の対象外')}
          </span>
        )}
      </span>
      {plan.promptUnlimited && count === 0 && (
        <span style={{ color: 'var(--red)' }}>
          {t('event-shop-unlimited-prompt', '上限なし: 回数を入れてください')}
        </span>
      )}
    </span>
  )
}

interface ShopRowProps {
  row: ShopListRow
  /** 効率順の行の順位と効率。効率の無い行は undefined。 */
  ranked?: { rank: number; efficiency: number }
  counts: ShopExchangeCounts
  remaining: ShopRemaining
  onRowCountChange: (row: ShopListRow, count: number) => void
  onWantedChange: (
    row: ShopListRow,
    wanted: boolean,
    viaKeyboard: boolean,
  ) => void
  onRemainingChange: (index: number, value: number | undefined) => void
  plan?: RowPlan
}

/** まとめた行の、回数が 1 以上の通貨ごとの回数（例: 武蔵うどん 2・江戸むすび 1）。 */
const RowBreakdown: React.FC<{
  parts: ReturnType<typeof rowCountOf>['parts']
}> = ({ parts }) => {
  const { t } = useTranslation('events')
  const label = useCurrencyLabel()
  if (parts.length === 0) return null
  return (
    <span className="block text-[11px] mt-0.5" style={{ color: 'var(--text3)' }}>
      {parts
        .map((part) =>
          t('event-shop-row-breakdown-part', '{{name}} {{n}}', {
            name: label(part),
            n: part.count.toLocaleString(),
          }),
        )
        .join('・')}
    </span>
  )
}

const ShopRowCountInput: React.FC<{
  row: ShopListRow
  name: string
  count: number
  limit: number | undefined
  onRowCountChange: (row: ShopListRow, count: number) => void
}> = ({ row, name, count, limit, onRowCountChange }) => {
  const { t } = useTranslation('events')
  return (
    <div className="h-7 w-10 sm:w-12">
      <Input
        type="number"
        min={0}
        {...(limit !== undefined ? { max: limit } : {})}
        value={count}
        onChange={(e) => onRowCountChange(row, toCount(e.target.value))}
        aria-label={t('event-shop-count-label', '{{name}} の交換回数', { name })}
        className="h-[133.333%] w-[133.333%] origin-top-left scale-75 px-1.5 text-base sm:px-2 md:text-base"
      />
    </div>
  )
}

export const ShopRow: React.FC<ShopRowProps> = (props) => {
  const { row, ranked, counts, remaining, onRowCountChange, plan } = props
  const [first] = row.items
  if (!first) return null
  const name = rowName(first)
  const { count, parts } = rowCountOf(row, counts, remaining)
  const limit = rowLimit(row, remaining)
  // 足りている・使わない・所持数が未入力の行も、回数を入れたら他の行と同じ色に戻す。
  const dimKind = plan?.status?.kind
  const dimmed = (dimKind === 'enough' || dimKind === 'unused' || dimKind === 'unentered') && count === 0
  const color = dimmed ? 'var(--text3)' : 'var(--text2)'
  return (
    <tr style={{ borderTop: '1px solid var(--border)', color }}>
      <td className="hidden sm:table-cell text-right pl-3 pr-1 py-1.5 tabular-nums" style={{ color: 'var(--text3)' }}>
        {ranked?.rank}
      </td>
      {/* 品目名が数文字ごとに折り返さないよう幅を取る。sm 未満は 375px でも横スクロールなしで収めるため、
          順位の列を隠し、アイコンを名前の上に置いて名前に幅を回す。表は残りの幅を品目名に回すので、最小幅は
          3文字分（4em）の下限に留め、他の列が広い交換所でもまず品目名の幅で吸収する。 */}
      <td className="pl-1.5 pr-0.5 sm:px-1 py-1.5 min-w-[4em] sm:min-w-[8em]">
        <span className="flex flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:gap-1.5">
          <Icon src={first.icon} />
          <ItemWantPopover
            row={row}
            wanted
            remaining={remaining}
            onChange={props.onWantedChange}
            onRemainingChange={props.onRemainingChange}
          />
        </span>
        {row.items.length > 1 && <RowBreakdown parts={parts} />}
        {plan && <RowPlanLabel plan={plan} count={count} />}
      </td>
      <td className="px-0.5 sm:px-1 py-1.5">
        {/* 数字を周りの 12px（text-xs）に揃える。iOS Safari は 16px 未満の入力欄にフォーカスすると画面を拡大するので、
            文字は 16px のまま 3/4 に縮めて 12px に見せる。縮めても配置の大きさは変わらないため、外側の箱で見た目の
            大きさ（sm 未満 40px・sm 以上 48px × 28px）を決め、入力欄はその 4/3 倍の大きさで左上を基点に縮める。 */}
        <ShopRowCountInput row={row} name={name} count={count} limit={limit} onRowCountChange={onRowCountChange} />
      </td>
      <td className="text-right px-0.5 sm:px-1 py-1.5 whitespace-nowrap">×{first.qty.toLocaleString()}</td>
      <td className="text-right px-0.5 sm:px-1 py-1.5"><LimitCell row={row} remaining={remaining} /></td>
      <td className="text-right px-0.5 sm:px-1 py-1.5"><CostCell row={row} /></td>
      <td className="text-right pl-0.5 pr-1.5 sm:pl-1 sm:pr-3 py-1.5 whitespace-nowrap tabular-nums" style={{ color: 'var(--text2)' }}>
        {ranked && formatEfficiency(ranked.efficiency)}
      </td>
    </tr>
  )
}
