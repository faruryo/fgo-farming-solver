'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox } from '@/components/ui/checkbox'
import { NP_ROLES, type NpView } from '../../lib/np-top3'
import { useRoleName } from './np-labels'
import { Segmented } from './segmented'

const ROLE_VALUES = ['every', ...NP_ROLES] as const

type NpViewControlsProps = {
  view: NpView
  onChange: (view: NpView) => void
  /** 手持ちに、宝具Lv が未入力の★4以下がいる */
  hasUnentered: boolean
}

/** 比べる相手の切り替え（バーサーカーと、宝具Lv未入力の扱い） */
export const NpCompareOptions = ({ view, onChange, hasUnentered }: NpViewControlsProps) => {
  const { t } = useTranslation('gacha')
  const unenteredLabel = t('unentered-label', '宝具Lv未入力の★4以下')
  return (
    <>
      <label className="flex min-h-11 cursor-pointer items-center gap-2">
        <Checkbox className="size-5" checked={view.berserker} onCheckedChange={(berserker) => onChange({ ...view, berserker })} />
        {t('berserker', 'バーサーカーも含めて比べる')}
      </label>
      {hasUnentered && (
        <div className="flex flex-wrap items-center gap-2">
          <span>{unenteredLabel}</span>
          <Segmented
            label={unenteredLabel}
            value={view.unentered === 5 ? '5' : '1'}
            options={[
              ['1', t('unentered-1', '宝具1とみなす')],
              ['5', t('unentered-5', '宝具5とみなす')],
            ]}
            onChange={(v) => onChange({ ...view, unentered: v === '5' ? 5 : 1 })}
          />
        </div>
      )}
    </>
  )
}

/** 比べ方の切り替え */
export const NpViewControls = (props: NpViewControlsProps) => {
  const { view, onChange } = props
  const { t } = useTranslation('gacha')
  const roleName = useRoleName()
  const roleLabel = t('role-label', '強くしたい役割')
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span>{roleLabel}</span>
        <Segmented
          label={roleLabel}
          value={view.role}
          options={ROLE_VALUES.map((r) => [r, r === 'every' ? t('role-every', 'すべて') : roleName(r)] as const)}
          onChange={(role) => onChange({ ...view, role })}
        />
      </div>
      <NpCompareOptions {...props} />
    </div>
  )
}
