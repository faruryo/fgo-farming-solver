'use client'

import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useHoldings } from '../../hooks/use-holdings'
import { useNpView } from '../../hooks/use-np-view'
import { useServantNp } from '../../hooks/use-servant-np'
import { hasUnenteredLowRarity, NP_ROLES, type NpRole, type NpView } from '../../lib/np-top3'
import type { WaveQuest } from '../../lib/quest-waves/types'
import { SERVANT_NP_VERSION, type ServantNpData } from '../../lib/servant-np/types'
import { GachaLoading } from '../gacha/gacha-loading'
import { useRoleName } from '../gacha/np-labels'
import { NpNote } from '../gacha/np-note'
import { NpCompareOptions } from '../gacha/np-view-controls'
import { Segmented } from '../gacha/segmented'
import { RankingList } from './ranking-list'
import { UpgradeTable } from './upgrade-table'

type Holding = ReturnType<typeof useHoldings>
type BoardProps = {
  data: ServantNpData
  quests: readonly WaveQuest[]
  holdings: Holding['holdings']
  levels: Holding['levels']
  view: NpView
  onViewChange: (view: NpView) => void
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2">
    <span>{label}</span>
    {children}
  </div>
)

type Choices = { role: NpRole; scope: 'own' | 'all'; npLv: '1' | '5' }

type RankControlsProps = {
  choices: Choices
  onChange: (choices: Choices) => void
  hasHoldings: boolean
}

/** 「強さ」の役割と対象の切り替え */
const RankControls = ({ choices, onChange, hasHoldings }: RankControlsProps) => {
  const { t } = useTranslation('gacha')
  const roleName = useRoleName()
  const roleLabel = t('strength-role-label', '役割')
  const scopeLabel = t('strength-scope-label', '比べる対象')
  const npLabel = t('strength-np-label', '全員の宝具Lv')
  return (
    <>
      <Field label={roleLabel}>
        <Segmented
          label={roleLabel}
          value={choices.role}
          options={NP_ROLES.map((r) => [r, roleName(r)] as const)}
          onChange={(role) => onChange({ ...choices, role })}
        />
      </Field>
      {hasHoldings && (
        <Field label={scopeLabel}>
          <Segmented
            label={scopeLabel}
            value={choices.scope}
            options={[
              ['own', t('strength-scope-own', '手持ち')],
              ['all', t('strength-scope-all', '全員')],
            ]}
            onChange={(scope) => onChange({ ...choices, scope })}
          />
        </Field>
      )}
      {choices.scope === 'all' && (
        <Field label={npLabel}>
          <Segmented
            label={npLabel}
            value={choices.npLv}
            options={[
              ['1', t('np-lv', '宝具{{lv}}', { lv: 1 })],
              ['5', t('np-lv', '宝具{{lv}}', { lv: 5 })],
            ]}
            onChange={(npLv) => onChange({ ...choices, npLv })}
          />
        </Field>
      )}
    </>
  )
}

const Board = ({ data, quests, holdings, levels, view, onViewChange }: BoardProps) => {
  const { t } = useTranslation('gacha')
  const [tab, setTab] = useState<'rank' | 'upgrade'>('rank')
  const [chosen, setChoices] = useState<Choices>({ role: 'finalAll', scope: 'own', npLv: '1' })
  // 手持ちが無ければ、選ぶ意味が無いので全員だけにする
  const choices: Choices = holdings.size === 0 ? { ...chosen, scope: 'all' } : chosen
  const { role, scope, npLv } = choices
  const own = tab === 'upgrade' || scope === 'own'

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={t('strength-tab-label', '表示の切り替え')}
        value={tab}
        options={[
          ['rank', t('strength-tab-rank', '強さ')],
          ['upgrade', t('strength-tab-upgrade', '何に使うと伸びるか')],
        ]}
        onChange={setTab}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
        {tab === 'rank' && <RankControls choices={choices} onChange={setChoices} hasHoldings={holdings.size > 0} />}
        <NpCompareOptions view={view} onChange={onViewChange} hasUnentered={own && hasUnenteredLowRarity(data, holdings)} />
      </div>
      {tab === 'rank' ? (
        <RankingList
          key={`${role}-${scope}-${npLv}`}
          data={data}
          quests={quests}
          holdings={holdings}
          levels={levels}
          view={view}
          role={role}
          scope={scope}
          npLv={npLv === '5' ? 5 : 1}
        />
      ) : (
        <UpgradeTable data={data} quests={quests} holdings={holdings} levels={levels} view={view} />
      )}
      <NpNote quests ranking />
    </div>
  )
}

/** 手持ちと、宝具と周回クエストの敵のデータが揃ってから並べる */
export const StrengthBoard = () => {
  const { t } = useTranslation('gacha')
  const { holdings, levels, loaded: holdingsLoaded } = useHoldings()
  const { view, setView, loaded: viewLoaded } = useNpView()
  const { data, quests, status } = useServantNp(true)
  // 内訳が無く、味方の前提も違うので、更新ジョブが作り直すまで並べない
  if (data && data.version !== SERVANT_NP_VERSION) {
    return <p className="text-[13px]">{t('strength-old-data', '周回の強さは、次のデータ更新のあとに出ます。')}</p>
  }
  if (status === 'error' || (status === 'ready' && !quests)) {
    return (
      <p role="alert" className="text-[13px]">
        {t('strength-load-error', '宝具か周回クエストの敵のデータを読み込めませんでした。時間をおいて再読み込みしてください。')}
      </p>
    )
  }
  if (!holdingsLoaded || !viewLoaded || !data || !quests) return <GachaLoading />
  return <Board data={data} quests={quests} holdings={holdings} levels={levels} view={view} onViewChange={setView} />
}
