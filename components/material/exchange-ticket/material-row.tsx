'use client'

import type { ReactNode } from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { getItemIconUrl } from '../../../lib/get-item-icon-url'
import type { DenominatorMode } from '../../../lib/material-selection-advisor'
import { advisorUnit, formatAdvisorNumber } from '../selection-advisor/advice'
import type { RatedMaterial } from './rate-ticket'

type Props = {
  row: RatedMaterial
  name: string
  icon: string | undefined
  owned: number | undefined
  mode: DenominatorMode
  /** ドロップのデータが無く、得かどうかを言えない。 */
  noDrop: boolean
  /** この券のどれをもらっても減らない。 */
  noGain: boolean
  buttonId: string
  /** 券を持っていないか、編集欄を開いている間は undefined。 */
  onExchange: (() => void) | undefined
  children?: ReactNode
}

const Description = ({ row, mode, noDrop, noGain }: Pick<Props, 'row' | 'mode' | 'noDrop' | 'noGain'>) => {
  const { t } = useTranslation('material')
  // 10 以上は整数で足りる。0 に丸まる小さな値は「約0」と見せない
  const round = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10 || 0.1)
  const cost = (n: number) => `${formatAdvisorNumber(round(n))}${advisorUnit(mode)}`
  if (noDrop || row.unknown) return null
  if (row.selfCost === null) {
    return <span>{t('exchange-ticket-no-free-drop', 'フリークエストで落ちないので比べられない')}</span>
  }
  if (row.value > 0) {
    return (
      <span className="font-semibold" style={{ color: 'var(--text)' }}>
        {t('exchange-ticket-value', '1個で約{{value}}減る', { value: cost(row.value) })}
      </span>
    )
  }
  if (row.recommended > 0) {
    return <span>{t('exchange-ticket-together', 'ほかのおすすめと一緒に交換すると減る')}</span>
  }
  if (noGain) {
    return <span>{t('exchange-ticket-self-cost', '自力だと1個 約{{value}}', { value: cost(row.selfCost) })}</span>
  }
  if (row.deficiency > 0) {
    return <span>{t('exchange-ticket-byproduct', 'ほかの周回のついでに揃う')}</span>
  }
  return null
}

const Shortage = ({ row }: { row: RatedMaterial }) => {
  const { t } = useTranslation('material')
  if (row.unknown) return null
  return row.deficiency > 0 ? (
    <span style={{ color: 'var(--red)' }}>{t('exchange-ticket-shortage', '不足 {{n}}', { n: row.deficiency })}</span>
  ) : (
    <span style={{ color: 'var(--green)' }}>{t('exchange-ticket-enough', '足りている')}</span>
  )
}

export const MaterialRow = ({ row, name, icon, owned, buttonId, onExchange, children, ...description }: Props) => {
  const { t } = useTranslation('material')
  return (
    <li
      className="px-2.5 py-2"
      style={{ borderTop: '1px solid var(--border)', background: row.recommended > 0 ? 'var(--accent)' : undefined }}
    >
      <div className="flex items-center gap-2">
        {icon ? (
          <Image src={getItemIconUrl(icon)} alt="" width={36} height={36} className="shrink-0" />
        ) : (
          <span className="size-9 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{name}</div>
          <div className="flex flex-wrap gap-x-2 text-xs" style={{ color: 'var(--text2)' }}>
            <span>
              {owned === undefined
                ? t('exchange-ticket-owned-unknown', '所持 未入力')
                : t('exchange-ticket-owned', '所持 {{n}}', { n: owned })}
            </span>
            <Shortage row={row} />
            <Description row={row} {...description} />
          </div>
        </div>
        {row.recommended > 0 && (
          <span className="shrink-0 text-center leading-tight" style={{ color: 'var(--gold)' }}>
            <span className="block text-[10px]">{t('exchange-ticket-recommended', 'おすすめ')}</span>{' '}
            <span className="text-base font-bold">
              {t('exchange-ticket-recommended-count', '{{n}}個', { n: row.recommended })}
            </span>
          </span>
        )}
        {onExchange && (
          <Button
            type="button"
            id={buttonId}
            variant="outline"
            className="h-10 shrink-0 px-2 text-xs"
            aria-label={t('exchange-ticket-did-label', '{{name}}を交換した', { name })}
            onClick={onExchange}
          >
            {t('exchange-ticket-did', '交換した')}
          </Button>
        )}
      </div>
      {children}
    </li>
  )
}
