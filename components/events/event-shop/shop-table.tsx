'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  orderShopByEfficiency,
  type ShopExchangeCounts,
  type ShopListRow,
  type ShopRemaining,
} from '../../../lib/event-shop-summary'
import {
  Card,
  COLUMN_COUNT,
  ROW_KEY_ATTR,
  UNWANTED_SUMMARY_ATTR,
  type RowPlan,
} from './shared'
import { ItemWantPopover, ShopRow } from './shop-row'

/**
 * 表の見出しの行。`group` は育成計画で分けたグループの見出しで、「効率順」「AP 換算なし」より強く出す。
 * `indented` はグループの中の「効率順」「AP 換算なし」で、1段下げる。
 */
const GroupLabelRow: React.FC<{
  children: React.ReactNode
  group?: boolean
  indented?: boolean
}> = ({ children, group = false, indented = false }) => {
  const padding = indented ? 'pl-6 pr-3' : 'px-3'
  const className = group
    ? 'text-left font-semibold px-3 py-1.5 text-xs'
    : `text-left font-medium py-1 text-[11px] ${padding}`
  return (
    <tr style={{ borderTop: '1px solid var(--border)' }}>
      <th
        colSpan={COLUMN_COUNT}
        scope="colgroup"
        className={className}
        style={{
          color: group ? 'var(--text)' : 'var(--text3)',
          background: 'var(--panel)',
        }}
      >
        {children}
      </th>
    </tr>
  )
}

type RankedShopRow = ReturnType<typeof orderShopByEfficiency>['ranked'][number]

/** 表に出す行のまとまり。`kind` は育成計画で分けたグループで、グループの見出しを出すときだけ付く。 */
interface ShopRowGroup {
  kind?: 'short' | 'other'
  ranked: RankedShopRow[]
  unpriced: ShopListRow[]
}

/**
 * 効率順に並べた行を、育成計画で不足のある行（上）とそれ以外（下）に分ける。各グループの中の順と順位は分ける前のまま。
 * 育成計画が使えないときや、どちらかのグループが空のときは、1つのまとまり（グループの見出しなし）にする。
 */
const groupShopRows = (
  ranked: RankedShopRow[],
  unpriced: ShopListRow[],
  planOf: (row: ShopListRow) => RowPlan | undefined,
): ShopRowGroup[] => {
  const whole: ShopRowGroup[] = [{ ranked, unpriced }]
  if (
    ![...ranked.map((r) => r.row), ...unpriced].some(
      (row) => planOf(row) !== undefined,
    )
  )
    return whole
  const isShort = (row: ShopListRow) => planOf(row)?.status?.kind === 'short'
  const short: ShopRowGroup = {
    kind: 'short',
    ranked: ranked.filter((r) => isShort(r.row)),
    unpriced: unpriced.filter(isShort),
  }
  const other: ShopRowGroup = {
    kind: 'other',
    ranked: ranked.filter((r) => !isShort(r.row)),
    unpriced: unpriced.filter((row) => !isShort(row)),
  }
  const isEmpty = (g: ShopRowGroup) =>
    g.ranked.length === 0 && g.unpriced.length === 0
  return isEmpty(short) || isEmpty(other) ? whole : [short, other]
}

/**
 * 1つのまとまりの見出しと行。グループの見出しは育成計画で分けたときだけ出し、
 * 「効率順」「AP 換算なし」はそのまとまりに効率のある行と無い行の両方があるときだけ出す。
 */
const ShopRowGroupRows: React.FC<{
  group: ShopRowGroup
  row: (shopRow: ShopListRow, rankedRow?: RankedShopRow) => React.ReactNode
}> = ({ group, row }) => {
  const { t } = useTranslation('events')
  const showLabels = group.unpriced.length > 0 && group.ranked.length > 0
  const indented = group.kind !== undefined
  return (
    <>
      {group.kind === 'short' && (
        <GroupLabelRow group>
          {t('event-shop-group-short', '育成に足りない品目')}
        </GroupLabelRow>
      )}
      {group.kind === 'other' && (
        <GroupLabelRow group>
          {t('event-shop-group-other', 'そのほかの品目')}
        </GroupLabelRow>
      )}
      {showLabels && (
        <GroupLabelRow indented={indented}>
          {t('event-shop-group-ranked', '効率順')}
        </GroupLabelRow>
      )}
      {group.ranked.map((r) => row(r.row, r))}
      {showLabels && (
        <GroupLabelRow indented={indented}>
          {t('event-shop-group-unpriced', 'AP 換算なし')}
        </GroupLabelRow>
      )}
      {group.unpriced.map((r) => row(r))}
    </>
  )
}

/** 表に出ている行の順（見出しの行は数えない）。 */
const displayOrder = (groups: ShopRowGroup[]): ShopListRow[] =>
  groups.flatMap((g) => [...g.ranked.map((r) => r.row), ...g.unpriced])

/**
 * 表の最後に畳んだ「いらない」の品目。開くと名前だけを並べ、名前を押すと品目名と同じポップアップを出す。
 * 開閉は保存せず、開くたびに閉じた状態から始める。
 */
const UnwantedRows: React.FC<{
  rows: ShopListRow[]
  remaining: ShopRemaining
  onWantedChange: (
    row: ShopListRow,
    wanted: boolean,
    viaKeyboard: boolean,
  ) => void
  onRemainingChange: (index: number, value: number | undefined) => void
}> = ({ rows, remaining, onWantedChange, onRemainingChange }) => {
  const { t } = useTranslation('events')
  const [open, setOpen] = useState(false)
  return (
    <div
      data-testid="shop-unwanted-items"
      className="px-3 py-2 text-xs"
      style={{ borderTop: '1px solid var(--border)' }}
    >
      <button
        type="button"
        {...{ [UNWANTED_SUMMARY_ATTR]: '' }}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="min-h-6 font-medium"
        style={{ color: 'var(--text2)' }}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'} </span>
        {t('event-shop-unwanted-count', 'いらない品目 {{count}} 件', {
          count: rows.length,
        })}
      </button>
      {open && (
        <ul
          className="flex flex-wrap gap-x-4 gap-y-2 mt-2"
          style={{ color: 'var(--text3)' }}
        >
          {rows.map((row) => (
            <li key={row.indices[0]}>
              <ItemWantPopover
                row={row}
                wanted={false}
                remaining={remaining}
                onChange={onWantedChange}
                onRemainingChange={onRemainingChange}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * 切り替えで行が表と「いらない品目」の間を動くと、押した品目名が描き直しで消え、フォーカスが body に落ちる。
 * 行き先を押した時点の並びで決めて1回だけ持ち、行が動いた描き直しのあとに移す。
 * 「いらない」にしたときは次の行（無ければ前の行、表に行が残らなければ「いらない品目」の見出し）、
 * 「欲しい」に戻したときは戻った行の品目名へ移す。タップやクリックで選んだときは画面をスクロールしない。
 */
const useFocusAfterWantedMove = (
  rows: ShopListRow[],
  /** 表に出ている「欲しい」の行の順（見出しの行は数えない）。 */
  order: ShopListRow[],
  setRowWanted: (row: ShopListRow, wanted: boolean) => void,
) => {
  const cardRef = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<{
    movedKey: number
    wanted: boolean
    target: number | 'unwanted-summary'
    viaKeyboard: boolean
  } | null>(null)
  const onWantedChange = (
    shopRow: ShopListRow,
    wanted: boolean,
    viaKeyboard: boolean,
  ) => {
    const key = shopRow.indices[0]
    const index = order.findIndex((r) => r.indices[0] === key)
    const isWanted = index >= 0
    if (wanted === isWanted) {
      pendingFocus.current = null
    } else if (wanted) {
      pendingFocus.current = { movedKey: key, wanted, target: key, viaKeyboard }
    } else {
      const neighbor = order[index + 1] ?? order[index - 1]
      pendingFocus.current = {
        movedKey: key,
        wanted,
        target: neighbor ? neighbor.indices[0] : 'unwanted-summary',
        viaKeyboard,
      }
    }
    setRowWanted(shopRow, wanted)
  }
  useEffect(() => {
    const pending = pendingFocus.current
    if (!pending) return
    // 設定の反映が遅れて行がまだ動いていなければ、動いた描き直しを待つ。
    const moved =
      rows.some((r) => r.indices[0] === pending.movedKey) === pending.wanted
    if (!moved) return
    pendingFocus.current = null
    const selector =
      pending.target === 'unwanted-summary'
        ? `[${UNWANTED_SUMMARY_ATTR}]`
        : `[${ROW_KEY_ATTR}="${pending.target}"]`
    // 「いらない品目」の名前にも同じ key が付くので、行き先が品目の行なら表の中から探す。
    const scope =
      pending.target === 'unwanted-summary'
        ? cardRef.current
        : cardRef.current?.querySelector('table')
    const element = scope?.querySelector<HTMLElement>(selector)
    if (!element) return
    if (pending.viaKeyboard) element.focus()
    else element.focus({ preventScroll: true })
  }, [rows])
  return { cardRef, onWantedChange }
}

export interface ShopTableList {
  wantedRows: ShopListRow[]
  unwantedRows: ShopListRow[]
  planOf: (row: ShopListRow) => RowPlan | undefined
  setRowCount: (row: ShopListRow, count: number) => void
  setRowWanted: (row: ShopListRow, wanted: boolean) => void
}

/**
 * 交換所の品目の1つの一覧。「欲しい」の行のうち、効率のある行を通貨をまたいで効率の高い順（順位つき）に、
 * その後に効率の無い行を交換所の順に並べ、「いらない」の行は表の最後に畳む。
 * 育成計画が使えるときは、不足のある行をまとめて上に、それ以外を下に並べる（順位は分ける前のまま）。
 * 交換回数は交換所の配列全体の添字で品目に結び付ける（並べ替えた後の位置は使わない）。
 */
const ShopTableHeader: React.FC = () => {
  const { t } = useTranslation('events')
  return (
    <thead>
      <tr className="whitespace-nowrap" style={{ color: 'var(--text3)' }}>
        <th className="hidden sm:table-cell text-right font-medium pl-3 pr-1 py-1.5">{t('event-shop-col-rank', '#')}</th>
        <th className="text-left font-medium pl-1.5 pr-0.5 sm:px-1 py-1.5">{t('event-shop-col-item', '品目')}</th>
        <th className="text-left font-medium px-0.5 sm:px-1 py-1.5">{t('event-shop-col-count', '回数')}</th>
        <th className="text-right font-medium px-0.5 sm:px-1 py-1.5">{t('event-shop-col-qty', '個数')}</th>
        <th className="text-right font-medium px-0.5 sm:px-1 py-1.5">{t('event-shop-col-limit', '上限')}</th>
        <th className="text-right font-medium px-0.5 sm:px-1 py-1.5">{t('event-shop-col-cost', '対価')}</th>
        <th className="text-right font-medium pl-0.5 pr-1.5 sm:pl-1 sm:pr-3 py-1.5">{t('event-shop-col-efficiency', 'AP/個')}</th>
      </tr>
    </thead>
  )
}

export const ShopTable: React.FC<{
  list: ShopTableList
  apPrices: Readonly<Record<number, number>>
  counts: ShopExchangeCounts
  remaining: ShopRemaining
  onRemainingChange: (index: number, value: number | undefined) => void
}> = ({ list, apPrices, counts, remaining, onRemainingChange }) => {
  const { wantedRows: rows, unwantedRows, planOf, setRowCount: onRowCountChange, setRowWanted } = list
  const { ranked, unpriced } = useMemo(() => orderShopByEfficiency(rows, apPrices), [rows, apPrices])
  const groups = groupShopRows(ranked, unpriced, planOf)
  const { cardRef, onWantedChange } = useFocusAfterWantedMove(rows, displayOrder(groups), setRowWanted)
  const row = (shopRow: ShopListRow, rankedRow?: { rank: number; efficiency: number }) => (
    <ShopRow
      key={shopRow.indices[0]}
      row={shopRow}
      ranked={rankedRow}
      counts={counts}
      remaining={remaining}
      onRowCountChange={onRowCountChange}
      onWantedChange={onWantedChange}
      onRemainingChange={onRemainingChange}
      plan={planOf(shopRow)}
    />
  )

  // 狭い幅では表の中だけを横スクロールにし、カードの外へはみ出さない。
  return (
    <Card testId="shop-item-list" cardRef={cardRef}>
      <div className="overflow-x-auto overflow-y-hidden">
        <table className="w-full text-xs">
          <ShopTableHeader />
          <tbody>
            {groups.map((group) => (
              <ShopRowGroupRows key={group.kind ?? 'all'} group={group} row={row} />
            ))}
          </tbody>
        </table>
      </div>
      {unwantedRows.length > 0 && (
        <UnwantedRows rows={unwantedRows} remaining={remaining} onWantedChange={onWantedChange} onRemainingChange={onRemainingChange} />
      )}
    </Card>
  )
}
