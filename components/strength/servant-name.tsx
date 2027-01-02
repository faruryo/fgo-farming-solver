'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import type { NpMember } from '../../lib/np-top3'
import { useClassName } from '../gacha/np-labels'
import { faceUrl } from '../gacha/top3-panel'

export const Face = ({ id }: { id: number }) => (
  <Image src={faceUrl(id)} alt="" width={32} height={32} unoptimized className="size-8 rounded-full border border-[color:var(--gold2)] object-cover" />
)

/** 名前、クラス、宝具Lv。同じ名前の別の騎がいるので、クラスも出す */
export const ServantName = ({ member: { servant, npLv, assumed } }: { member: NpMember }) => {
  const { t } = useTranslation('gacha')
  const className = useClassName()
  return (
    <>
      {servant.name}{' '}
      <span className="text-[11px] font-normal text-[color:var(--text2)]">
        {className(servant.className)}・{assumed ? t('np-unknown', '宝具Lv未入力') : t('np-lv', '宝具{{lv}}', { lv: npLv })}
      </span>
    </>
  )
}
