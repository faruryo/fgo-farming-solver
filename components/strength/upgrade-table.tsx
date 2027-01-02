'use client'

import React, { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Holdings } from '../../lib/lucky-bag'
import { compareUpgrades, sortByUpgrade, UPGRADES, type Upgrade, type UpgradeRow } from '../../lib/np-strength'
import type { NpView } from '../../lib/np-top3'
import type { WaveQuest } from '../../lib/quest-waves/types'
import type { ServantLevels } from '../../lib/servant-levels'
import type { ServantNpData } from '../../lib/servant-np/types'
import { Note } from '../lucky-bag/note'
import { Face, ServantName } from './servant-name'

type UpgradeTableProps = {
  data: ServantNpData
  quests: readonly WaveQuest[]
  holdings: Holdings
  levels: ServantLevels
  view: NpView
}

const useUpgradeName = () => {
  const { t } = useTranslation('gacha')
  const names = new Map<Upgrade, string>([
    ['np', t('strength-up-np', '宝具+1')],
    ['lv100', t('strength-up-lv100', 'Lv100')],
    ['lv120', t('strength-up-lv120', 'Lv120')],
    ['fou', t('strength-up-fou', 'フォウ2000')],
  ])
  return (upgrade: Upgrade) => names.get(upgrade) ?? upgrade
}

const SortHeader = ({ sort, onSort }: { sort: Upgrade; onSort: (upgrade: Upgrade) => void }) => {
  const name = useUpgradeName()
  return (
    <thead>
      <tr>
        {UPGRADES.map((upgrade) => (
          <th key={upgrade} scope="col" aria-sort={upgrade === sort ? 'descending' : 'none'}>
            <button
              type="button"
              onClick={() => onSort(upgrade)}
              className={`min-h-11 w-full cursor-pointer border-b-2 ${upgrade === sort ? 'border-[color:var(--navy)] font-bold text-[color:var(--navy)]' : 'border-[color:var(--border)] font-semibold text-[color:var(--text2)]'}`}
            >
              {name(upgrade)}
              <span aria-hidden>{upgrade === sort ? ' ▼' : ''}</span>
            </button>
          </th>
        ))}
      </tr>
    </thead>
  )
}

/** 名前を上の段に置き、375px でも4列が収まるようにする */
const ServantRows = ({ row: { member, counts } }: { row: UpgradeRow }) => {
  const { t } = useTranslation('gacha')
  return (
    <tbody className="border-b border-[color:var(--border)]">
      <tr>
        <th scope="rowgroup" colSpan={UPGRADES.length} className="pt-1.5 text-left font-semibold">
          <span className="flex items-center gap-2">
            <Face id={member.id} />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <ServantName member={member} />
            </span>
          </span>
        </th>
      </tr>
      <tr>
        {UPGRADES.map((upgrade) => {
          const value = counts.get(upgrade) ?? null
          return (
            <td key={upgrade} className={`pb-1.5 text-center ${value ? 'font-bold' : 'text-[color:var(--text3)]'}`}>
              {value === null ? t('strength-done', '済') : t('strength-count', '{{n}}件', { n: value })}
            </td>
          )
        })}
      </tr>
    </tbody>
  )
}

export const UpgradeTable = ({ data, quests, holdings, levels, view }: UpgradeTableProps) => {
  const { t } = useTranslation(['gacha', 'luckyBag'])
  const [sort, setSort] = useState<Upgrade>('np')
  const { rows, questTotal } = useMemo(
    () => compareUpgrades(data, quests, holdings, levels, view),
    [data, quests, holdings, levels, view],
  )

  if (holdings.size === 0) {
    return (
      <Note
        text={t('strength-upgrade-empty', '所持を入れると、何に使うと伸びるかを比べられます。')}
        linkLabel={t('luckyBag:no-holdings-link', '育成素材計算機で所持を入れる')}
      />
    )
  }
  if (rows.length === 0) return <p className="text-[13px]">{t('top-none', '手持ちにいません')}</p>

  return (
    <div>
      <p className="mb-1 text-xs text-[color:var(--text2)]">
        {t('strength-upgrade-lead', 'その強化を1つだけしたときに、上位3騎に入るか順位が上がる周回クエストの件数です（4つの役割を合わせます）。')}
        {t('strength-upgrade-total', '件数は、全{{n}}件中。', { n: questTotal })}
      </p>
      <table className="w-full table-fixed text-xs">
        <SortHeader sort={sort} onSort={setSort} />
        {sortByUpgrade(rows, sort).map((row) => (
          <ServantRows key={row.member.id} row={row} />
        ))}
      </table>
    </div>
  )
}
