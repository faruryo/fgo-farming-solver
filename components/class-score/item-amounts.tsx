'use client'

import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Coins, Flame, Landmark, Sparkles } from 'lucide-react'
import { ItemIdentity } from '../common/ItemIdentity'
import { useMaterialCatalog } from '../../hooks/use-material-catalog'
import { createItemIconUrlOf, type ItemIconUrlOf } from '../../lib/class-score/item-icons'
import { getClassScoreItemName } from '../../lib/class-score/item-names'

export const QP_ID = '1'
export const SAND_ID = '50'
export const TORCH_IDS = ['51', '52', '53']

export const isMonumentId = (id: string) => /^71\d\d$/.test(id)

const amountOf = (materials: Record<string, number>, id: string): number => {
  const val: unknown = Reflect.get(materials, id)
  return typeof val === 'number' ? val : 0
}

export const useItemIconUrlOf = (): ItemIconUrlOf => {
  const { catalog } = useMaterialCatalog()
  return useMemo(() => createItemIconUrlOf(catalog?.items), [catalog])
}

const FallbackIcon: React.FC<{ id: string }> = ({ id }) => {
  if (id === QP_ID) return <Coins className="w-4 h-4 text-amber-500" aria-hidden />
  if (id === SAND_ID) return <Sparkles className="w-4 h-4 text-sky-500" aria-hidden />
  if (TORCH_IDS.includes(id)) return <Flame className="w-4 h-4 text-orange-500" aria-hidden />
  return <Landmark className="w-4 h-4 text-violet-500" aria-hidden />
}

const ItemTile: React.FC<{
  id: string
  amount: number
  iconUrlOf: ItemIconUrlOf
  qpTestId?: string
}> = ({ id, amount, iconUrlOf, qpTestId }) => {
  const { t } = useTranslation('classScore')
  const name = getClassScoreItemName(id)
  const iconUrl = iconUrlOf(id)
  const isQp = id === QP_ID
  return (
    <div
      data-testid={`item-tile-${id}`}
      className={`flex min-w-0 flex-col items-center justify-between gap-1 rounded-md bg-muted/40 px-1 py-2 text-center ${amount === 0 ? 'opacity-40' : ''}`}
    >
      {iconUrl ? (
        <ItemIdentity icon={iconUrl} name={name} />
      ) : (
        <span className="flex min-h-8 flex-col items-center justify-center gap-0.5 text-[10px] leading-tight text-muted-foreground">
          <FallbackIcon id={id} />
          <span>{name}</span>
        </span>
      )}
      <span
        className="text-sm font-semibold tabular-nums text-foreground"
        data-testid={isQp ? qpTestId : undefined}
        data-value={amount}
      >
        {isQp
          ? t('card.qp-oku', '{{value}}億', { value: (amount / 100000000).toFixed(2) })
          : amount.toLocaleString()}
      </span>
    </div>
  )
}

/** アイテムごとに、画像の下に数を置いたタイルを3列で並べる。 */
export const ItemTiles: React.FC<{
  ids: string[]
  materials: Record<string, number>
  iconUrlOf: ItemIconUrlOf
  qpTestId?: string
}> = ({ ids, materials, iconUrlOf, qpTestId }) => (
  <div className="grid grid-cols-3 gap-1.5">
    {ids.map((id) => (
      <ItemTile
        key={id}
        id={id}
        amount={amountOf(materials, id)}
        iconUrlOf={iconUrlOf}
        qpTestId={qpTestId}
      />
    ))}
  </div>
)

/** アイテムごとに、画像・名前・数の行を2列で並べる。 */
export const ItemRows: React.FC<{
  items: { id: string; amount: number }[]
  iconUrlOf: ItemIconUrlOf
}> = ({ items, iconUrlOf }) => (
  <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border/40 bg-muted/40 p-2 text-xs">
    {items.map(({ id, amount }) => {
      const name = getClassScoreItemName(id)
      const iconUrl = iconUrlOf(id)
      return (
        <div key={id} data-testid={`item-row-${id}`} className="flex min-w-0 items-center gap-1.5">
          {iconUrl && <ItemIdentity icon={iconUrl} name={name} size={28} className="shrink-0" />}
          <div className="min-w-0 leading-tight">
            <span className="block text-foreground/90">{name}</span>
            <span className="block font-mono text-muted-foreground">×{amount.toLocaleString()}</span>
          </div>
        </div>
      )
    })}
  </div>
)
