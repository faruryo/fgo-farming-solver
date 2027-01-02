'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { classNames } from '../../lib/class-names'
import { getClassIconUrl } from '../../lib/get-class-icon-url'
import type { NpEnemy, NpRole } from '../../lib/np-top3'

const CLASS_NAMES_JA = new Map(Object.entries(classNames.ja))

/** 知らないクラスは undefined（内部の英語名を画面に出さない） */
export const classNameJa = (className: string | undefined) => CLASS_NAMES_JA.get(className ?? '')

export const useClassName = () => {
  const { t } = useTranslation('gacha')
  return (className: string | undefined) => classNameJa(className) ?? t('class-other', 'その他')
}

export const useRoleName = () => {
  const { t } = useTranslation('gacha')
  const names = new Map<NpRole, string>([
    ['finalAll', t('role-final-all', '最終・全体')],
    ['finalOne', t('role-final-one', '最終・単体')],
    ['midAll', t('role-mid-all', '道中・全体')],
    ['midOne', t('role-mid-one', '道中・単体')],
  ])
  return (role: NpRole) => names.get(role) ?? role
}

export const useEnemyName = () => {
  const { t } = useTranslation('gacha')
  return (enemy: NpEnemy) => (enemy === 'mix' ? t('enemy-mix', '混成') : (classNameJa(enemy) ?? enemy))
}

/** 相手のクラスの印。混成はアイコンが無いので文字で出す */
export const EnemyMark = ({ enemy, alt, size }: { enemy: NpEnemy; alt: string; size: number }) => {
  const { t } = useTranslation('gacha')
  if (enemy === 'mix') {
    return (
      <span className="inline-block rounded bg-[color:var(--navy)] px-1 text-[11px] font-bold leading-snug text-white">
        {t('enemy-mix', '混成')}
      </span>
    )
  }
  return (
    <Image
      src={getClassIconUrl(enemy, 5)}
      alt={alt}
      title={alt || undefined}
      width={size}
      height={size}
      unoptimized
      className="inline-block align-middle"
      style={{ width: size, height: size }}
    />
  )
}
