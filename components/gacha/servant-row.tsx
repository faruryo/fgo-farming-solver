'use client'

import React from 'react'
import { Check, Heart } from 'lucide-react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { getClassIconUrl } from '../../lib/get-class-icon-url'
import type { GachaServant } from '../../lib/lucky-bag'
import { servantLvCap, type NpJudgement } from '../../lib/np-top3'
import { SERVANT_NP_LV_MAX } from '../../lib/servant-levels'
import { classNameJa, useClassName } from './np-labels'
import { NpVerdict, VerdictLine } from './np-verdict'

type ServantRowProps = {
  servant: GachaServant
  /** undefined は未所持、null は所持していて宝具Lv が未入力 */
  npLv: number | null | undefined
  lv: number | undefined
  judgement: NpJudgement
  wanted: boolean
  skipped: boolean
  onToggleWanted: (id: number) => void
  onToggleSkip: (id: number) => void
}

const Face = ({ servant, dim }: { servant: GachaServant; dim: boolean }) => {
  const icon = servant.className ? getClassIconUrl(servant.className, servant.rarity) : ''
  return (
    <span className={`relative block size-12 ${dim ? 'opacity-50' : ''}`}>
      <Image src={servant.face} alt="" width={48} height={48} unoptimized className="size-full rounded-full border-2 border-[color:var(--gold2)] object-cover" />
      {icon && (
        <Image src={icon} alt={classNameJa(servant.className) ?? ''} width={20} height={20} unoptimized className="absolute -bottom-1 -left-1 size-5" />
      )}
    </span>
  )
}

const Levels = ({ npLv, lv, rarity }: { npLv: number | null | undefined; lv: number | undefined; rarity: number }) => {
  const { t } = useTranslation('gacha')
  let np = t('unowned', '未所持')
  if (npLv === null) np = t('np-unknown', '宝具Lv未入力')
  else if (npLv === SERVANT_NP_LV_MAX) np = t('np-lv', '宝具{{lv}}', { lv: npLv })
  else if (npLv !== undefined) np = t('np-step', '宝具{{from}}→{{to}}', { from: npLv, to: npLv + 1 })

  let level = t('lv-unknown', 'Lv未入力')
  if (lv !== undefined) level = t('lv', 'Lv{{lv}}', { lv })
  if (lv !== undefined && lv < servantLvCap(rarity)) level = t('lv-growing', 'Lv{{lv}}（育成中）', { lv })

  return (
    <>
      <span className="rounded-full border border-[color:var(--border2)] bg-[color:var(--panel)] px-2.5 font-bold">{np}</span>
      {npLv !== undefined && <span>{level}</span>}
    </>
  )
}

type SkipProps = { label: string; skipped: boolean; onClick: () => void }

/** 小さい文字のまま、押せる範囲だけを広げる */
const SkipButton = ({ label, skipped, onClick }: SkipProps) => {
  const { t } = useTranslation('gacha')
  return (
    <button
      type="button"
      aria-pressed={skipped}
      aria-label={label}
      onClick={onClick}
      className="relative ml-auto inline-flex cursor-pointer items-center gap-0.5 py-1 text-[11px] underline underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 aria-pressed:font-bold aria-pressed:text-[color:var(--navy)]"
    >
      {skipped && <Check aria-hidden className="size-3" />}
      {t('skip', '重ねなくていい')}
    </button>
  )
}

const Verdict = ({ judgement, off }: { judgement: NpJudgement; off: boolean }) => {
  const { t } = useTranslation('gacha')
  if (off) return <VerdictLine>{t('verdict-skipped', '重ねなくていいにしたので、数えていません。')}</VerdictLine>
  const { assumedNpLv, kind } = judgement
  return (
    <>
      {assumedNpLv !== undefined && kind !== 'excluded' && (
        <VerdictLine>{t('verdict-assumed', '宝具Lv が未入力なので、宝具{{lv}}として計算しています。', { lv: assumedNpLv })}</VerdictLine>
      )}
      <NpVerdict judgement={judgement} />
    </>
  )
}

export const ServantRow = ({ servant, npLv, lv, judgement, wanted, skipped, onToggleWanted, onToggleSkip }: ServantRowProps) => {
  const { t } = useTranslation('gacha')
  const classLabel = useClassName()
  const name = { name: servant.name, className: classLabel(servant.className) }
  const stackable = npLv !== undefined && npLv !== SERVANT_NP_LV_MAX
  const off = stackable && skipped

  return (
    <div className="grid grid-cols-[52px_minmax(0,1fr)_44px] gap-2.5 border-t border-[color:var(--border)] py-2.5">
      <Face servant={servant} dim={off} />
      <div>
        <p className="text-[13px] font-bold text-[color:var(--navy)] [overflow-wrap:anywhere]">{servant.name}</p>
        <div className="my-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-[color:var(--text2)]">
          <Levels npLv={npLv} lv={lv} rarity={servant.rarity} />
          {stackable && (
            <SkipButton
              label={t('skip-label', '{{name}}（{{className}}）は重ねなくていい', name)}
              skipped={skipped}
              onClick={() => onToggleSkip(servant.id)}
            />
          )}
        </div>
        <Verdict judgement={judgement} off={off} />
      </div>
      <button
        type="button"
        aria-pressed={wanted}
        aria-label={t('wanted-label', '{{name}}（{{className}}）がほしい', name)}
        onClick={() => onToggleWanted(servant.id)}
        className={`flex size-11 cursor-pointer items-center justify-center rounded-[10px] border ${
          wanted ? 'border-[color:var(--red)] bg-[#fdf0f0]' : 'border-[color:var(--border2)] bg-[color:var(--panel2)]'
        }`}
      >
        <Heart aria-hidden className={`size-6 ${wanted ? 'fill-[color:var(--red)] text-[color:var(--red)]' : 'fill-white text-[color:var(--steel)]'}`} />
      </button>
    </div>
  )
}
