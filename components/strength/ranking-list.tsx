'use client'

import React, { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Holdings } from '../../lib/lucky-bag'
import { everyMember, ownMembers, rankStrength, type StrengthRow } from '../../lib/np-strength'
import type { NpRole, NpView } from '../../lib/np-top3'
import type { WaveQuest } from '../../lib/quest-waves/types'
import type { ServantLevels } from '../../lib/servant-levels'
import type { ServantNpData } from '../../lib/servant-np/types'
import { Breakdown } from './breakdown'
import { Face, ServantName } from './servant-name'

/** 全員は250騎ほどになるので、この数ずつ出す */
const PAGE = 50

type RankingListProps = {
  data: ServantNpData
  quests: readonly WaveQuest[]
  holdings: Holdings
  levels: ServantLevels
  view: NpView
  role: NpRole
  scope: 'own' | 'all'
  /** 全員の宝具Lv */
  npLv: 1 | 5
}

type RowProps = { row: StrengthRow; rank: number; total: number; owned: boolean }

const Row = ({ row: { member, score, hits, breakdown }, rank, total, owned }: RowProps) => {
  const { t } = useTranslation('gacha')
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <li className="border-b border-[color:var(--border)]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="grid w-full cursor-pointer grid-cols-[24px_32px_minmax(0,1fr)_auto] items-center gap-2 py-1.5 text-left text-xs"
      >
        <b className="text-center text-[color:var(--gold)]">{rank}</b>
        <Face id={member.id} />
        <span className="font-semibold [overflow-wrap:anywhere]">
          <ServantName member={member} />
          {owned && (
            <span className="ml-1 inline-block rounded border border-[color:var(--navy)] px-1 text-[11px] font-normal text-[color:var(--navy)]">
              {t('strength-owned', '手持ち')}
            </span>
          )}
          <span aria-hidden className="mt-0.5 block h-1 rounded bg-[color:var(--gold2)]" style={{ width: `${score}%` }} />
        </span>
        <span className="text-right">
          <b className="block">{t('strength-score', '強さ {{n}}', { n: score })}</b>
          <span className="block text-[11px] text-[color:var(--text2)]">
            {t('strength-hits', '上位3騎 {{n}}/{{total}}件', { n: hits, total })}
          </span>
        </span>
      </button>
      {open && (
        <div id={id}>
          {breakdown && <Breakdown breakdown={breakdown} />}
        </div>
      )}
    </li>
  )
}

export const RankingList = ({ data, quests, holdings, levels, view, role, scope, npLv }: RankingListProps) => {
  const { t } = useTranslation('gacha')
  const [shown, setShown] = useState(PAGE)
  const { rows, questTotal } = useMemo(() => {
    const members = scope === 'own' ? ownMembers(data, holdings, levels, view) : everyMember(data, npLv, view)
    return rankStrength(data, quests, members, role)
  }, [data, quests, holdings, levels, view, role, scope, npLv])

  return (
    <div>
      <p className="mb-1 text-xs text-[color:var(--text2)]">
        {t('strength-rank-lead', 'この役割で戦うウェーブすべての敵への威力の平均で並べ、1位を100にしています。騎を押すと理由が出ます。')}
        {scope === 'all' && t('strength-all-lead', '手持ちの育成は使わず、どの騎も上限 Lv・フォウくん +1000 で比べます。')}
      </p>
      {rows.length === 0 && (
        <p className="text-[13px]">
          {questTotal === 0
            ? t('strength-no-wave', 'この役割で戦うウェーブがある周回クエストは、今のデータにありません。')
            : t('top-none', '手持ちにいません')}
        </p>
      )}
      <ol>
        {rows.slice(0, shown).map((row, i) => (
          <Row
            key={row.member.id}
            row={row}
            rank={i + 1}
            total={questTotal}
            owned={scope === 'all' && holdings.has(row.member.id)}
          />
        ))}
      </ol>
      {rows.length > shown && (
        <button
          type="button"
          onClick={() => setShown(shown + PAGE)}
          className="mt-2 min-h-11 w-full cursor-pointer rounded-lg border border-[color:var(--border)] text-xs font-semibold"
        >
          {t('strength-more', 'もっと見る（残り{{n}}騎）', { n: rows.length - shown })}
        </button>
      )}
    </div>
  )
}
