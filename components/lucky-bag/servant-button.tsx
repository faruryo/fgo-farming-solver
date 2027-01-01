'use client'

import React from 'react'
import { Heart } from 'lucide-react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { classNames } from '../../lib/class-names'
import { getClassIconUrl } from '../../lib/get-class-icon-url'
import type { GachaServant } from '../../lib/lucky-bag'
import { SERVANT_NP_LV_MAX } from '../../lib/servant-levels'

const CLASS_NAMES_JA = new Map(Object.entries(classNames.ja))

/** 知らないクラスは undefined（内部の英語名を画面に出さない） */
export const classNameJa = (className: string | undefined) =>
  CLASS_NAMES_JA.get(className ?? '')

type ServantButtonProps = {
  servant: GachaServant
  /** undefined は未所持、null は所持していて宝具Lv が未入力 */
  npLv: number | null | undefined
  wanted: boolean
  onToggle: (id: number) => void
}

const holdingClass = (npLv: number | null | undefined): string => {
  if (npLv === undefined)
    return 'border-[color:var(--green)] bg-[color:var(--green)] font-bold text-white'
  if (npLv === SERVANT_NP_LV_MAX)
    return 'border-dashed border-[color:var(--border2)] text-[color:var(--text2)]'
  return 'border-[color:var(--border2)] bg-[color:var(--panel)] font-bold text-[color:var(--text2)]'
}

const Face = ({
  servant,
  wanted,
}: {
  servant: GachaServant
  wanted: boolean
}) => {
  const icon = servant.className
    ? getClassIconUrl(servant.className, servant.rarity)
    : ''
  return (
    <span className="relative block size-[60px] shrink-0">
      <Image
        src={servant.face}
        alt=""
        width={60}
        height={60}
        unoptimized
        className="size-full rounded-full border-2 border-[color:var(--gold2)] object-cover"
      />
      {icon && (
        <Image
          src={icon}
          alt=""
          width={22}
          height={22}
          unoptimized
          className="absolute -bottom-1 -left-1 size-[22px]"
        />
      )}
      <Heart
        aria-hidden
        className={`absolute -right-1 -top-1 size-6 ${
          wanted
            ? 'fill-[color:var(--red)] text-white'
            : 'fill-white text-[color:var(--steel)]'
        }`}
      />
    </span>
  )
}

export const ServantButton = ({
  servant,
  npLv,
  wanted,
  onToggle,
}: ServantButtonProps) => {
  const { t } = useTranslation('luckyBag')
  let holding = t('unowned', '未所持')
  if (npLv === null) holding = t('owned', '所持')
  else if (npLv !== undefined) holding = t('np-lv', '宝具{{lv}}', { lv: npLv })
  const className = classNameJa(servant.className)
  const label = className
    ? t('face-label', '{{name}}（{{className}}）{{holding}} ほしい', {
        name: servant.name,
        className,
        holding,
      })
    : t('face-label-no-class', '{{name}} {{holding}} ほしい', {
        name: servant.name,
        holding,
      })

  return (
    <button
      type="button"
      aria-pressed={wanted}
      aria-label={label}
      onClick={() => onToggle(servant.id)}
      className={`flex min-h-11 min-w-0 cursor-pointer flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center ${
        wanted
          ? 'border-[color:var(--red)] bg-[#fdf0f0]'
          : 'border-transparent hover:bg-[color:var(--panel)]'
      }`}
    >
      <Face servant={servant} wanted={wanted} />
      <span className="w-full grow text-[11px] leading-tight [overflow-wrap:anywhere]">
        {servant.name}
      </span>
      <span
        className={`rounded-full border px-2 text-[11px] ${holdingClass(npLv)}`}
      >
        {holding}
      </span>
    </button>
  )
}
