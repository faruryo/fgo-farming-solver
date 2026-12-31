'use client'

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/number-field'

type Props = {
  name: string
  /** 持っている券の枚数。 */
  max: number
  owned: number | undefined
  recommended: number
  qtyId: string
  onCancel: () => void
  onCommit: (qty: number, ownedAfter: number) => void
}

const FIELD = 'flex flex-wrap items-center justify-between gap-2 text-sm'

/**
 * 個数と交換後の所持数の下書き。触るまでは最新のおすすめに従い（おすすめは遅れて届く）、触った後は打った値を守る。
 * 交換後の所持数は、個数を変えるたびに今の所持数から計算し直す。
 */
const useDraft = ({ max, owned, recommended }: Pick<Props, 'max' | 'owned' | 'recommended'>) => {
  const [draft, setDraft] = useState<{ qty?: number | null; after?: number | null }>({})
  const qty = draft.qty === undefined ? Math.min(max, Math.max(1, recommended)) : draft.qty
  const computedAfter = owned === undefined || qty === null ? null : owned + qty
  const after = draft.after === undefined ? computedAfter : draft.after
  const changeQty = (next: number | null) => setDraft({ qty: next })
  const setAfter = (next: number | null) => setDraft({ qty, after: next })
  const over = qty !== null && qty > max
  const valid =
    qty !== null && Number.isInteger(qty) && qty >= 1 && !over && after !== null && Number.isInteger(after) && after >= 0
  return { qty, after, over, valid, changeQty, setAfter }
}

const QtyField = ({
  max,
  qtyId,
  qty,
  over,
  onChange,
}: Pick<Props, 'max' | 'qtyId'> & { qty: number | null; over: boolean; onChange: (next: number | null) => void }) => {
  const { t } = useTranslation('material')
  return (
    <div className={FIELD}>
      <label htmlFor={qtyId}>
        {t('exchange-ticket-qty', '交換した数')}
        <span className="ml-1 text-xs" style={{ color: 'var(--text3)' }}>
          {t('exchange-ticket-qty-max', '／ {{n}}枚', { n: max })}
        </span>
      </label>
      <div className="ml-auto flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          className="size-10 text-lg"
          aria-label={t('exchange-ticket-decrement', '1減らす')}
          disabled={(qty ?? 0) <= 1}
          onClick={() => onChange((qty ?? 0) - 1)}
        >
          −
        </Button>
        <NumberField
          id={qtyId}
          value={qty}
          onValueChange={onChange}
          aria-invalid={over || undefined}
          className="h-10 w-16 text-center font-bold tabular-nums"
        />
        <Button
          type="button"
          variant="outline"
          className="size-10 text-lg"
          aria-label={t('exchange-ticket-increment', '1増やす')}
          disabled={(qty ?? 0) >= max}
          onClick={() => onChange((qty ?? 0) + 1)}
        >
          ＋
        </Button>
      </div>
    </div>
  )
}

export const ExchangeEditor = ({ name, max, owned, recommended, qtyId, onCancel, onCommit }: Props) => {
  const { t } = useTranslation('material')
  const { qty, after, over, valid, changeQty, setAfter } = useDraft({ max, owned, recommended })
  const afterId = `${qtyId}-after`
  return (
    <div
      role="group"
      aria-label={t('exchange-ticket-editor', '{{name}}を交換した数', { name })}
      className="mt-2 grid gap-2 rounded-lg p-3"
      style={{ border: '1px solid var(--gold2)', background: 'var(--panel2)' }}
    >
      <QtyField max={max} qtyId={qtyId} qty={qty} over={over} onChange={changeQty} />
      {over && (
        <p role="alert" className="text-xs" style={{ color: 'var(--red)' }}>
          {t('exchange-ticket-over', '持っている{{n}}枚を超えています', { n: max })}
        </p>
      )}
      <div className={FIELD}>
        <span>
          <label htmlFor={afterId}>{t('exchange-ticket-after', '交換後の所持数')}</label>
          <span className="ml-1 text-xs" style={{ color: 'var(--text3)' }}>
            {owned === undefined
              ? t('exchange-ticket-now-unknown', '今は未入力')
              : t('exchange-ticket-now', '今 {{n}}', { n: owned })}
          </span>
        </span>
        <NumberField id={afterId} value={after} onValueChange={setAfter} className="h-10 w-20 text-right tabular-nums" />
      </div>
      {owned === undefined && after === null && (
        <p className="text-xs" style={{ color: 'var(--red)' }}>
          {t('exchange-ticket-after-required', 'ゲームに出ている所持数を入れてください')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="h-10 px-4" onClick={onCancel}>
          {t('exchange-ticket-cancel', 'やめる')}
        </Button>
        <Button
          type="button"
          className="h-10 px-4 font-bold"
          disabled={!valid}
          // valid なら qty と after は数
          onClick={() => onCommit(qty as number, after as number)}
        >
          {t('exchange-ticket-commit', '反映する')}
        </Button>
      </div>
    </div>
  )
}
