'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TargetKey } from '../../interfaces/atlas-academy'
import { MaterialsForServants } from '../../lib/get-materials'
import { MaterialCatalogItem, MaterialCatalogServant } from '../../lib/material-catalog'
import { useChaldeaState } from '../../hooks/use-chaldea-state'
import { useRequiredMaterials } from '../../hooks/use-required-materials'
import { useServantLevels } from '../../hooks/use-servant-levels'
import type { ServantLevelImportRow } from '../../lib/servant-levels'
import { withCurrentSkills, withOwnedServants } from '../../lib/servant-roster-owned'
import { createServantState, ServantState } from '../../hooks/create-chaldea-state'
import { computeServantResult } from '../../lib/required-materials'
import { useTrackingLedger } from '../../hooks/use-tracking-ledger'
import { groupActiveEventBonuses, nextEventBonusBoundary } from '../../lib/event-bonus'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { safeSetItem } from '../../lib/storage/safe-storage'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { applyViewPatch, DEFAULT_MATERIAL_VIEW, hasViewFilter, parseMaterialView, type MaterialView, type ServantFilter, type ServantSortMode } from '../../lib/material-view'
import { ClassId } from '../../constants/classes'
import { ServantCard } from './servant-card'
import { ServantRosterImport } from './servant-roster-import'
import { ServantLevelDialog } from './servant-level-dialog'
import { PageHeader } from '../common/page-header'
import {
  applyGlobalTargetToState,
  GlobalTargetPanel,
  isServantDone,
  matchesServantFilter,
  MaterialFilterBar,
  MaterialStatsAside,
  sortServants,
  TrackingSuggestionBanner,
} from './parts/material-index-controls'

export type MaterialIndexProps = {
  servants: MaterialCatalogServant[]
  materials: MaterialsForServants
  items: MaterialCatalogItem[]
  locale?: string
}

const DEFAULT_SERVANT_STATE = createServantState()

function useEventBonusFilter(servants: MaterialCatalogServant[]) {
  // '' は指定なし、'all' は開催中の全イベント、'event:<id>' はそのイベント、それ以外は EventBonusGroup.key。
  const [eventBonusFilter, setEventBonusFilter] = useState('')
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))
  const activeEvents = useMemo(() => groupActiveEventBonuses(servants, nowSec), [servants, nowSec])

  useEffect(() => {
    const boundary = nextEventBonusBoundary(servants, nowSec)
    if (boundary === undefined) return
    // setTimeout は約24.8日を超える遅延を即時実行してしまうため上限で切る（届いたら次の境界を測り直す）。
    const delay = Math.min((boundary - nowSec) * 1000, 2 ** 31 - 1)
    const timer = setTimeout(() => setNowSec(Math.floor(Date.now() / 1000)), delay)
    return () => clearTimeout(timer)
  }, [servants, nowSec])

  const eventBonusIdsByValue = useMemo(() => {
    const byValue = new Map<string, Set<number>>()
    // 開催中が無いときに空の 'all' を残すと、選んだまま終了した画面で全騎が消えて解除もできなくなる。
    if (activeEvents.length > 0) byValue.set('all', new Set(activeEvents.flatMap((e) => [...e.servantIds])))
    for (const e of activeEvents) {
      byValue.set(`event:${e.eventId}`, e.servantIds)
      for (const g of e.groups) byValue.set(g.key, g.servantIds)
    }
    return byValue
  }, [activeEvents])

  // 境界をまたいで選んでいた選択肢が消えたら、指定なしに戻す。値を残すと、後で同じ値の選択肢が現れたとき勝手に効き直す。
  if (eventBonusFilter && !eventBonusIdsByValue.has(eventBonusFilter)) setEventBonusFilter('')
  const eventBonusIds = eventBonusIdsByValue.get(eventBonusFilter)
  const activeEventBonusFilter = eventBonusIds ? eventBonusFilter : ''

  return { activeEvents, eventBonusIdsByValue, eventBonusIds, activeEventBonusFilter, setEventBonusFilter }
}

function useServantHashScroll(params: {
  mounted: boolean
  servants: MaterialCatalogServant[]
  sorted: MaterialCatalogServant[]
  onResetFiltersForHash: () => void
  onClearHashOverride: () => void
}) {
  const { mounted, servants, sorted, onResetFiltersForHash, onClearHashOverride } = params
  const [currentHash, setCurrentHash] = useState('')
  const processedHash = useRef('')

  useEffect(() => {
    const handleHashChange = () => {
      setCurrentHash(window.location.hash)
      if (!window.location.hash.startsWith('#svt-')) onClearHashOverride()
    }
    window.addEventListener('hashchange', handleHashChange)
    setCurrentHash(window.location.hash)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [onClearHashOverride])

  useEffect(() => {
    if (!mounted) return
    if (!currentHash.startsWith('#svt-')) {
      processedHash.current = ''
      return
    }
    if (currentHash === processedHash.current) return

    const svtId = parseInt(currentHash.replace('#svt-', ''))
    if (isNaN(svtId)) return

    if (!sorted.some((s) => s.id === svtId)) {
      if (servants.some((s) => s.id === svtId)) {
        onResetFiltersForHash()
        return
      }
    }

    const timer = setTimeout(() => {
      const el = document.getElementById(currentHash.substring(1))
      if (!el) return
      // smooth にしない: 途中の数百枚を描かせると iOS の描画負荷が増える (#126)
      el.scrollIntoView({ behavior: 'auto', block: 'center' })
      el.classList.add('u-highlight')
      processedHash.current = currentHash
      setTimeout(() => el.classList.remove('u-highlight'), 5000)
    }, 400)
    return () => clearTimeout(timer)
  }, [mounted, servants, sorted, currentHash, onResetFiltersForHash])
}

function useLevelDialogState(servantFilterRef: React.RefObject<HTMLSelectElement | null>) {
  const [levelDialogOpen, setLevelDialogOpen] = useState(false)
  const [levelEditing, setLevelEditing] = useState<{ servantId: number; button: HTMLButtonElement } | null>(null)
  const markedUnownedRef = useRef<number | null>(null)

  const handleEditLevel = useCallback((servantId: number, button: HTMLButtonElement) => {
    setLevelEditing({ servantId, button })
    setLevelDialogOpen(true)
  }, [])

  const handleLevelDialogOpenChangeComplete = useCallback(
    (open: boolean) => {
      if (open) return
      setLevelEditing(null)
      const id = markedUnownedRef.current
      if (id === null) return
      markedUnownedRef.current = null
      const ownedButton = document.getElementById(`svt-${id}`)?.querySelector<HTMLButtonElement>('.c-owned-btn')
      ;(ownedButton ?? servantFilterRef.current)?.focus()
    },
    [servantFilterRef],
  )

  const handleLevelDialogFinalFocus = () => (markedUnownedRef.current === null ? levelEditing?.button ?? null : false)

  const markPendingUnowned = useCallback((servantId: number) => {
    markedUnownedRef.current = servantId
  }, [])

  return {
    levelDialogOpen,
    setLevelDialogOpen,
    levelEditing,
    markPendingUnowned,
    handleEditLevel,
    handleLevelDialogOpenChangeComplete,
    handleLevelDialogFinalFocus,
  }
}

function countOwnedAndDone(
  servants: MaterialCatalogServant[],
  chaldeaState: Record<string, ServantState>,
  gtAsc: number,
  gtSkill: number,
  gtAppend: number,
) {
  let owned = 0
  let done = 0
  servants.forEach((s) => {
    const st = Reflect.get(chaldeaState, String(s.id)) as ServantState | undefined
    if (!st || st.disabled) return
    owned++
    if (isServantDone(st, gtAsc, gtSkill, gtAppend)) done++
  })
  return { ownedCount: owned, doneCount: done }
}

const ServantGridSection = ({
  sorted,
  hasActiveFilter,
  clearButton,
  chaldeaState,
  globalState,
  levelById,
  handleSetServantState,
  handleWillStartChange,
  handleOnStartChange,
  handleEditLevel,
}: {
  sorted: MaterialCatalogServant[]
  hasActiveFilter: boolean
  clearButton: React.ReactNode
  chaldeaState: Record<string, ServantState>
  globalState: ServantState
  levelById: Map<string, { lv?: number; npLv?: number }>
  handleSetServantState: (id: string) => (update: (prev: ServantState) => ServantState) => void
  handleWillStartChange: (id: string) => (target: TargetKey, idx: number, prev: number, next: number) => boolean
  handleOnStartChange: (id: string) => (target: TargetKey, idx: number, prev: number, next: number) => void
  handleEditLevel: (servantId: number, button: HTMLButtonElement) => void
}) => {
  const { t } = useTranslation('material')
  if (sorted.length === 0) {
    return (
      <div className="c-empty">
        <div className="c-empty-icon">◎</div>
        <div className="c-empty-msg">条件に一致するサーヴァントはいません</div>
        {hasActiveFilter && clearButton}
      </div>
    )
  }
  return (
    <>
      <div className="c-servant-hint">{t('owned-card-gesture-hint', 'タップ:+1 ／ 右クリック・長押し:-1')}</div>
      <div className="c-servant-grid">
        {sorted.map((s) => (
          <ServantCard
            key={s.id}
            servant={s}
            state={(Reflect.get(chaldeaState, String(s.id)) as ServantState | undefined) ?? DEFAULT_SERVANT_STATE}
            globalState={globalState}
            setState={handleSetServantState(s.id.toString())}
            onWillStartChange={handleWillStartChange(s.id.toString())}
            onStartChange={handleOnStartChange(s.id.toString())}
            lv={levelById.get(s.id.toString())?.lv}
            npLv={levelById.get(s.id.toString())?.npLv}
            onEditLevel={handleEditLevel}
          />
        ))}
      </div>
    </>
  )
}

function useMaterialViewState() {
  const [savedView, setSavedView, viewLoaded] = useLocalStorage(
    STORAGE_KEYS.MATERIAL_VIEW,
    DEFAULT_MATERIAL_VIEW,
    { onGet: parseMaterialView },
  )
  // #svt-<id> で隠れた騎へ飛んだ表示の間だけ、保存した絞り込みを書き換えずに外す
  const [hashOverride, setHashOverride] = useState(false)
  const view = applyViewPatch(hashOverride, savedView, () => ({}))
  const updateView = (patch: (v: MaterialView) => Partial<MaterialView>) => {
    setSavedView((prev) => applyViewPatch(hashOverride, prev, patch))
    setHashOverride(false)
  }
  const setSelClass = (c: ClassId) => updateView(() => ({ class: c }))
  const setServantFilter = (f: ServantFilter) => updateView(() => ({ servantFilter: f }))
  const setSortMode = (m: ServantSortMode) => updateView(() => ({ sortMode: m }))
  const toggleRarity = (r: number) =>
    updateView((v) => ({ rarities: v.rarities.includes(r) ? v.rarities.filter((x) => x !== r) : [...v.rarities, r] }))
  const resetViewFilters = () => updateView(() => ({ class: 'all', rarities: [], servantFilter: 'all' }))

  return {
    view,
    viewLoaded,
    setHashOverride,
    setSelClass,
    setServantFilter,
    setSortMode,
    toggleRarity,
    resetViewFilters,
  }
}

function getGlobalTargets(chaldeaState: Record<string, ServantState>) {
  const globalState = chaldeaState.all ?? DEFAULT_SERVANT_STATE
  return {
    globalState,
    gtAsc: chaldeaState.all?.targets.ascension.ranges[0]?.end ?? 4,
    gtSkill: chaldeaState.all?.targets.skill.ranges[0]?.end ?? 10,
    gtAppend: chaldeaState.all?.targets.appendSkill.ranges[0]?.end ?? 10,
  }
}

export const Index = ({
  servants = [],
  materials = {},
  items = [],
}: MaterialIndexProps) => {
  const router = useRouter()
  const { t } = useTranslation('material')
  const ids = useMemo(() => servants.map((s) => s.id.toString()), [servants])
  const [chaldeaState, setChaldeaState] = useChaldeaState(ids)
  // サーヴァントの状態が変わるたびに育成ぶんを書き直す（素材計算の実行を待たない）
  useRequiredMaterials(materials)
  const { levels, importLevels, setServantLevel } = useServantLevels()
  const levelById = useMemo(() => new Map(Object.entries(levels)), [levels])
  const servantFilterRef = useRef<HTMLSelectElement>(null)
  const {
    levelDialogOpen,
    setLevelDialogOpen,
    levelEditing,
    markPendingUnowned,
    handleEditLevel,
    handleLevelDialogOpenChangeComplete,
    handleLevelDialogFinalFocus,
  } = useLevelDialogState(servantFilterRef)

  const {
    view,
    viewLoaded,
    setHashOverride,
    setSelClass,
    setServantFilter,
    setSortMode,
    toggleRarity,
    resetViewFilters,
  } = useMaterialViewState()
  const { class: selClass, rarities: selRarities, servantFilter, sortMode } = view

  const {
    activeEvents,
    eventBonusIdsByValue,
    eventBonusIds,
    activeEventBonusFilter,
    setEventBonusFilter,
  } = useEventBonusFilter(servants)

  const [showGlobal, setShowGlobal] = useState(false)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const itemsById = useMemo(
    () => Object.fromEntries(items.map((it) => [it.id.toString(), it])),
    [items],
  )
  const servantsById = useMemo(
    () => Object.fromEntries(servants.map((s) => [s.id.toString(), s])),
    [servants],
  )

  const {
    trackingMode,
    setTrackingMode,
    trackingDismissed,
    setTrackingDismissed,
    hasPossessionInput,
    checkStartChange,
    applyStartChange,
  } = useTrackingLedger({ materials, servantsById, itemsById })

  const { globalState, gtAsc, gtSkill, gtAppend } = getGlobalTargets(chaldeaState)

  const applyGlobal = useCallback(
    (field: 'asc' | 'skill' | 'append', value: number) => {
      setChaldeaState((prev) => applyGlobalTargetToState(prev, field, value))
    },
    [setChaldeaState],
  )

  const { ownedCount, doneCount } = useMemo(
    () => countOwnedAndDone(servants, chaldeaState, gtAsc, gtSkill, gtAppend),
    [servants, chaldeaState, gtAsc, gtSkill, gtAppend],
  )

  const hasActiveFilter = hasViewFilter(view) || activeEventBonusFilter !== ''
  const clearFilters = () => {
    resetViewFilters()
    setEventBonusFilter('')
  }

  const filtered = useMemo(
    () =>
      servants.filter((s) =>
        matchesServantFilter(s, {
          selClass,
          selRarities,
          activeEventBonusFilter,
          eventBonusIds,
          servantFilter,
          chaldeaState,
          gtAsc,
          gtSkill,
          gtAppend,
        }),
      ),
    [servants, selClass, selRarities, activeEventBonusFilter, eventBonusIds, servantFilter, chaldeaState, gtAsc, gtSkill, gtAppend],
  )

  const sorted = useMemo(() => sortServants(filtered, sortMode), [filtered, sortMode])

  const handleResetFiltersForHash = useCallback(() => {
    setHashOverride(true)
    setEventBonusFilter('')
  }, [setEventBonusFilter, setHashOverride])
  const handleClearHashOverride = useCallback(() => setHashOverride(false), [setHashOverride])
  useServantHashScroll({
    mounted,
    servants,
    sorted,
    onResetFiltersForHash: handleResetFiltersForHash,
    onClearHashOverride: handleClearHashOverride,
  })

  const handleSetServantState = useCallback(
    (id: string) => (update: (prev: ServantState) => ServantState) => {
      setChaldeaState((prev) => ({ ...prev, [id]: update(Reflect.get(prev, id)) }))
    },
    [setChaldeaState],
  )
  const handleMarkUnowned = useCallback(
    (servantId: number) => {
      markPendingUnowned(servantId)
      handleSetServantState(servantId.toString())((prev) => ({ ...prev, disabled: true }))
    },
    [handleSetServantState, markPendingUnowned],
  )
  const handleRosterConfirm = useCallback(
    (rows: ServantLevelImportRow[]) => {
      importLevels(rows)
      setChaldeaState((prev) => withCurrentSkills(withOwnedServants(prev, rows.map((r) => r.id)), rows))
    },
    [importLevels, setChaldeaState],
  )
  const handleWillStartChange = useCallback(
    (id: string) => (target: TargetKey, idx: number, prev: number, next: number): boolean =>
      checkStartChange(id, target, idx, prev, next),
    [checkStartChange],
  )
  const handleOnStartChange = useCallback(
    (id: string) => (target: TargetKey, idx: number, prev: number, next: number) =>
      applyStartChange(id, target, idx, prev, next),
    [applyStartChange],
  )

  const handleCalc = () => {
    const result = computeServantResult(chaldeaState, materials)
    if (safeSetItem(STORAGE_KEYS.MATERIAL_SERVANT_RESULT, JSON.stringify(result)).ok) {
      window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: STORAGE_KEYS.MATERIAL_SERVANT_RESULT } }))
    }
    router.push('/material/result')
  }

  const levelEditingServant = levelEditing
    ? (Reflect.get(servantsById, levelEditing.servantId.toString()) as MaterialCatalogServant | undefined)
    : undefined
  const showSuggestionBanner = mounted && !trackingMode && !trackingDismissed && hasPossessionInput
  const clearButton = (
    <button type="button" className="c-hide-toggle" onClick={clearFilters}>
      {t('clear-filters', '絞り込みを解除')}
    </button>
  )

  if (!mounted || !viewLoaded) return <div className="c-page" />

  return (
    <div className="c-page">
      <div className="c-page-inner">
        <PageHeader
          en="MATERIAL CALCULATOR"
          title="育成素材計算機"
          aside={<MaterialStatsAside ownedCount={ownedCount} doneCount={doneCount} totalCount={servants.length} />}
        >
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/material/class-score"
              className="inline-flex items-center text-xs font-semibold text-primary hover:underline gap-1 bg-primary/10 px-2.5 py-1 rounded-full transition-colors"
            >
              <span>{t('class-score-link', 'クラススコア目標設定')}</span>
              <span>→</span>
            </Link>
            <ServantRosterImport servants={servants} levels={levels} chaldeaState={chaldeaState} onConfirm={handleRosterConfirm} />
          </div>
        </PageHeader>

        <GlobalTargetPanel
          showGlobal={showGlobal}
          onToggleShow={() => setShowGlobal((v) => !v)}
          gtAsc={gtAsc}
          gtSkill={gtSkill}
          gtAppend={gtAppend}
          applyGlobal={applyGlobal}
          trackingMode={trackingMode}
          setTrackingMode={setTrackingMode}
          setTrackingDismissed={setTrackingDismissed}
        />

        {showSuggestionBanner && (
          <TrackingSuggestionBanner
            onEnable={() => {
              setTrackingMode(true)
              setTrackingDismissed(true)
            }}
            onDismiss={() => setTrackingDismissed(true)}
          />
        )}

        <MaterialFilterBar
          selClass={selClass}
          setSelClass={setSelClass}
          selRarities={selRarities}
          toggleRarity={toggleRarity}
          activeEvents={activeEvents}
          activeEventBonusFilter={activeEventBonusFilter}
          eventBonusIdsByValue={eventBonusIdsByValue}
          setEventBonusFilter={setEventBonusFilter}
          sortMode={sortMode}
          setSortMode={setSortMode}
          servantFilter={servantFilter}
          setServantFilter={setServantFilter}
          servantFilterRef={servantFilterRef}
          hasActiveFilter={hasActiveFilter}
          clearButton={clearButton}
        />

        <ServantGridSection
          sorted={sorted}
          hasActiveFilter={hasActiveFilter}
          clearButton={clearButton}
          chaldeaState={chaldeaState}
          globalState={globalState}
          levelById={levelById}
          handleSetServantState={handleSetServantState}
          handleWillStartChange={handleWillStartChange}
          handleOnStartChange={handleOnStartChange}
          handleEditLevel={handleEditLevel}
        />
      </div>

      <ServantLevelDialog
        open={levelDialogOpen}
        servant={levelEditingServant ? { id: levelEditingServant.id, name: levelEditingServant.name } : null}
        level={levelEditing ? levelById.get(levelEditing.servantId.toString()) : undefined}
        onOpenChange={setLevelDialogOpen}
        onOpenChangeComplete={handleLevelDialogOpenChangeComplete}
        finalFocus={handleLevelDialogFinalFocus}
        onSave={setServantLevel}
        onMarkUnowned={handleMarkUnowned}
      />

      <div className="c-calc-footer">
        <button className="c-calc-btn" onClick={handleCalc}>
          <span className="c-calc-btn-en">CALCULATE MATERIALS</span>
          <span className="c-calc-btn-jp">必要な素材を計算する</span>
        </button>
      </div>
    </div>
  )
}
