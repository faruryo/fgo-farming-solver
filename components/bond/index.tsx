'use client'

import Image from 'next/image'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useMaterialCatalog } from '../../hooks/use-material-catalog'
import type { BondTrackerState } from '../../lib/bond/state'
import type { MaterialCatalogBondUpCraftEssence, MaterialCatalogServant } from '../../lib/material-catalog'
import { advisorServants, CraftEssenceAdvisor } from './craft-essence-advisor'
import { BondEstimateTable } from './estimate-table'
import { BondServantCard, ClassIcon } from './servant-card'
import { useBondTracker } from './use-bond-tracker'

const SEARCH_LIMIT = 20

function TeapotStockControls({
  stock,
  usedTeapots,
  onStockChange,
}: Readonly<{ stock: number; usedTeapots: number; onStockChange: (stock: number) => void }>) {
  const { t } = useTranslation('bond')
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex w-fit items-center gap-3" htmlFor="bond-teapot-stock">
          <span>{t('teapot-stock', 'ティーポット所持数')}</span>
          <Input
            id="bond-teapot-stock"
            type="number"
            inputMode="numeric"
            min={0}
            className="w-24"
            value={stock || ''}
            onChange={e => onStockChange(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
          />
        </label>
        {stock > 0 && (
          <span className="text-xs tabular-nums" style={{ color: 'var(--text3)' }} data-testid="bond-teapot-used">
            {t('teapot-used-summary', '合計 {{used}} / {{stock}}個 使用', { used: usedTeapots, stock })}
          </span>
        )}
      </div>
      <p className="text-[11px]" style={{ color: 'var(--text3)' }}>
        {t(
          'teapot-note',
          '所持しているティーポットを全クエストで分け合い、ストームポッドやAPの消費が大きいクエストから自動で割り当てます',
        )}
      </p>
    </>
  )
}

function TeapotSettings({
  teapot,
  usedTeapots,
  onChange,
  useApples,
  onUseApplesChange,
}: Readonly<{
  teapot: BondTrackerState['teapot']
  usedTeapots: number
  onChange: (teapot: Partial<BondTrackerState['teapot']>) => void
  useApples: boolean
  onUseApplesChange: (useApples: boolean) => void
}>) {
  const { t } = useTranslation('bond')
  return (
    <div className="c-card flex flex-col gap-2 p-3 text-sm">
      <label className="flex w-fit items-center gap-3">
        <Switch
          checked={teapot.enabled}
          onCheckedChange={enabled => onChange({ enabled })}
          aria-label={t('teapot-enabled', 'ティーポットを使う')}
        />
        <span>{t('teapot-enabled', 'ティーポットを使う')}</span>
      </label>
      {teapot.enabled && (
        <TeapotStockControls
          stock={teapot.stock}
          usedTeapots={usedTeapots}
          onStockChange={stock => onChange({ stock })}
        />
      )}
      <label className="flex w-fit items-center gap-3">
        <Switch
          checked={useApples}
          onCheckedChange={onUseApplesChange}
          aria-label={t('use-apples', 'りんご・石を使う')}
        />
        <span>{t('use-apples', 'りんご・石を使う')}</span>
      </label>
    </div>
  )
}

function ServantSearch({
  servants,
  registered,
  onAdd,
}: Readonly<{ servants: MaterialCatalogServant[]; registered: Set<number>; onAdd: (servant: MaterialCatalogServant) => void }>) {
  const { t } = useTranslation('bond')
  const [query, setQuery] = useState('')
  const keyword = query.trim()
  const matches = keyword ? servants.filter(s => s.name.includes(keyword)).slice(0, SEARCH_LIMIT) : []
  return (
    <div className="flex flex-col gap-1">
      <Input
        type="search"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder={t('search-servant', 'サーヴァント名で検索して追加')}
        aria-label={t('search-servant', 'サーヴァント名で検索して追加')}
      />
      {matches.length > 0 && (
        <ul className="c-card flex max-h-64 flex-col overflow-y-auto p-1 text-sm">
          {matches.map(s => (
            <li key={s.id}>
              <button
                type="button"
                className="flex w-full justify-between gap-2 rounded px-2 py-1 text-left hover:bg-muted disabled:opacity-50"
                disabled={registered.has(s.id)}
                onClick={() => {
                  onAdd(s)
                  setQuery('')
                }}
              >
                <span className="flex items-center gap-1">
                  {s.face ? <Image src={s.face} alt="" width={28} height={28} className="rounded" /> : null}
                  <ClassIcon servant={s} size={18} />
                  {s.name}
                </span>
                {registered.has(s.id) && <span className="text-xs">{t('registered', '登録済み')}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type BondTrackerBodyProps = { servants: MaterialCatalogServant[]; bondUpCraftEssences: MaterialCatalogBondUpCraftEssence[] | undefined }

function BondTrackerBody({ servants, bondUpCraftEssences }: Readonly<BondTrackerBodyProps>) {
  const { t } = useTranslation('bond')
  const tracker = useBondTracker(servants)
  if (tracker.isLoading) return <p>{t('loading', '読み込んでいます…')}</p>
  return (
    <div className="flex flex-col gap-4">
      <TeapotSettings
        teapot={tracker.state.teapot}
        usedTeapots={tracker.summary.total.teapotRuns}
        onChange={tracker.setTeapot}
        useApples={tracker.state.useApples}
        onUseApplesChange={tracker.setUseApples}
      />
      <Tabs defaultValue="input">
        <TabsList>
          <TabsTrigger value="input">{t('tab-input', '入力')}</TabsTrigger>
          <TabsTrigger value="estimate">{t('tab-estimate', '見積もり')}</TabsTrigger>
          <TabsTrigger value="advisor">{t('tab-advisor', '礼装の提案')}</TabsTrigger>
        </TabsList>
        <TabsContent value="input" className="flex flex-col gap-3">
          <ServantSearch
            servants={servants}
            registered={new Set(tracker.state.entries.map(e => e.servantId))}
            onAdd={tracker.addServant}
          />
          {tracker.cards.length === 0 && (
            <p className="text-sm" style={{ color: 'var(--text3)' }}>
              {t('empty', '絆を上げたいサーヴァントを追加してください')}
            </p>
          )}
          {tracker.cards.map(({ servant, candidates, estimate }) => (
            <BondServantCard
              key={estimate.entry.servantId}
              servant={servant}
              candidates={candidates}
              estimate={estimate}
              teapotEnabled={tracker.state.teapot.enabled}
              plannedLaps={tracker.plannedLaps}
              podFreeQuestIds={tracker.podFreeQuestIds}
              onChange={tracker.updateEntry}
              onRemove={() => tracker.removeEntry(estimate.entry.servantId)}
            />
          ))}
        </TabsContent>
        <TabsContent value="estimate">
          <BondEstimateTable
            summary={tracker.summary}
            cards={tracker.cards}
            questsById={tracker.questsById}
            plannedLaps={tracker.plannedLaps}
            useApples={tracker.state.useApples}
          />
        </TabsContent>
        <TabsContent value="advisor">
          <CraftEssenceAdvisor registered={advisorServants(tracker.cards)} essences={bondUpCraftEssences} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

export function BondTracker() {
  const { t } = useTranslation('bond')
  const { catalog, failed, reload } = useMaterialCatalog()
  if (failed)
    return (
      <div className="flex flex-col items-start gap-2">
        <p>{t('catalog-load-error', 'サーヴァントデータを読み込めません。')}</p>
        <Button variant="outline" onClick={reload}>{t('catalog-retry', '再試行')}</Button>
      </div>
    )
  if (!catalog) return <p>{t('loading', '読み込んでいます…')}</p>
  return <BondTrackerBody servants={catalog.servants} bondUpCraftEssences={catalog.bondUpCraftEssences} />
}
