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
import { groupActiveEventBonuses, nextEventBonusBoundary, type ActiveEventBonuses, type EventBonusGroup } from '../../lib/event-bonus'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { safeSetItem } from '../../lib/storage/safe-storage'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { applyViewPatch, DEFAULT_MATERIAL_VIEW, hasViewFilter, parseMaterialView, type MaterialView, type ServantFilter, type ServantSortMode } from '../../lib/material-view'
import Image from 'next/image'
import { CLASS_LIST, ClassId } from '../../constants/classes'
import { getClassIconUrl } from '../../lib/get-class-icon-url'
import { ServantCard } from './servant-card'
import { ServantRosterImport } from './servant-roster-import'
import { ServantLevelDialog } from './servant-level-dialog'
import { PageHeader } from '../common/page-header'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export type MaterialIndexProps = {
  servants: MaterialCatalogServant[]
  materials: MaterialsForServants
  items: MaterialCatalogItem[]
  locale?: string
}

const DEFAULT_SERVANT_STATE = createServantState()

export const Index = ({
  servants = [],
  materials = {},
  items = [],
}: MaterialIndexProps) => {
  const router = useRouter()
  const { t } = useTranslation('material')
  const ids = useMemo(() => servants.map(s => s.id.toString()), [servants])
  const [chaldeaState, setChaldeaState] = useChaldeaState(ids)
  // サーヴァントの状態が変わるたびに育成ぶんを書き直す（素材計算の実行を待たない）
  useRequiredMaterials(materials)
  const { levels, importLevels, setServantLevel } = useServantLevels()
  const levelById = useMemo(() => new Map(Object.entries(levels)), [levels])
  // 小窓の開閉と、直しているサーヴァント・開いたボタンは分けて持つ。後者は閉じ終わるまで残す
  // （閉じる途中で見出しが空になったり、フォーカスの戻り先が無くなったりしないため）
  const [levelDialogOpen, setLevelDialogOpen] = useState(false)
  const [levelEditing, setLevelEditing] = useState<{ servantId: number; button: HTMLButtonElement } | null>(null)
  const handleEditLevel = useCallback((servantId: number, button: HTMLButtonElement) => {
    setLevelEditing({ servantId, button })
    setLevelDialogOpen(true)
  }, [])
  // 小窓から未所持に戻した騎。開いた Lv 表示のボタンはカードから消えるので、閉じ終わってから
  // そのカードの「未所持」ボタン（絞り込みで隠れたら絞り込みの選択欄）へフォーカスを移す
  const markedUnownedRef = useRef<number | null>(null)
  const servantFilterRef = useRef<HTMLSelectElement>(null)
  const handleLevelDialogOpenChangeComplete = useCallback((open: boolean) => {
    if (open) return
    setLevelEditing(null)
    const id = markedUnownedRef.current
    if (id === null) return
    markedUnownedRef.current = null
    const ownedButton = document.getElementById(`svt-${id}`)?.querySelector<HTMLButtonElement>('.c-owned-btn')
    ;(ownedButton ?? servantFilterRef.current)?.focus()
  }, [])
  const handleLevelDialogFinalFocus = () => (markedUnownedRef.current === null ? levelEditing?.button ?? null : false)

  const [savedView, setSavedView, viewLoaded] = useLocalStorage(STORAGE_KEYS.MATERIAL_VIEW, DEFAULT_MATERIAL_VIEW, { onGet: parseMaterialView })
  // #svt-<id> で隠れた騎へ飛んだ表示の間だけ、保存した絞り込みを書き換えずに外す
  const [hashOverride, setHashOverride] = useState(false)
  const view = applyViewPatch(hashOverride, savedView, () => ({}))
  const { class: selClass, rarities: selRarities, servantFilter, sortMode } = view
  // 外した表示の上で操作したら、見えている状態（初期値）から変えて保存する
  const updateView = (patch: (v: MaterialView) => Partial<MaterialView>) => {
    setSavedView(prev => applyViewPatch(hashOverride, prev, patch))
    setHashOverride(false)
  }
  const setSelClass = (c: ClassId) => updateView(() => ({ class: c }))
  const setServantFilter = (f: ServantFilter) => updateView(() => ({ servantFilter: f }))
  const setSortMode = (m: ServantSortMode) => updateView(() => ({ sortMode: m }))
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
    if (activeEvents.length > 0) byValue.set('all', new Set(activeEvents.flatMap(e => [...e.servantIds])))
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
  const eventBonusLabel = (g: Pick<EventBonusGroup, 'damage' | 'bond'>) => [
    g.damage ? t('event-bonus-damage', '特攻{{value}}%', { value: g.damage }) : null,
    g.bond ? t('event-bonus-bond', '絆+{{value}}%', { value: g.bond }) : null,
  ].filter(Boolean).join(t('event-bonus-separator', '・'))
  const eventLabel = (e: ActiveEventBonuses) => {
    const name = e.eventName?.split('\n')[0]
    if (!name) return t('event-bonus-event-id', 'イベント {{id}}', { id: e.eventId })
    return name.length > 24 ? t('event-bonus-event-name-truncated', '{{name}}…', { name: name.slice(0, 24) }) : name
  }
  const eventBonusOptions = (e: ActiveEventBonuses) => e.groups.map(g => (
    <option key={g.key} value={g.key}>
      {t('event-bonus-option', '{{label}}（{{count}}）', { label: eventBonusLabel(g), count: g.servantIds.size })}
    </option>
  ))
  const [showGlobal, setShowGlobal] = useState(false)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const itemsById = useMemo(() => {
    const map: Record<string, MaterialCatalogItem> = {}
    items.forEach(it => { map[it.id.toString()] = it })
    return map
  }, [items])

  const servantsById = useMemo(() => {
    const map: Record<string, MaterialCatalogServant> = {}
    servants.forEach(s => { map[s.id.toString()] = s })
    return map
  }, [servants])

  const {
    trackingMode,
    setTrackingMode,
    trackingDismissed,
    setTrackingDismissed,
    hasPossessionInput,
    checkStartChange,
    applyStartChange,
  } = useTrackingLedger({ materials, servantsById, itemsById })

  const [currentHash, setCurrentHash] = useState('')
  const processedHash = useRef('')
  useEffect(() => {
    const handleHashChange = () => {
      setCurrentHash(window.location.hash)
      if (!window.location.hash.startsWith('#svt-')) setHashOverride(false)
    }
    window.addEventListener('hashchange', handleHashChange)
    setCurrentHash(window.location.hash)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])


  const gtAsc    = chaldeaState.all?.targets.ascension.ranges[0]?.end ?? 4
  const gtSkill  = chaldeaState.all?.targets.skill.ranges[0]?.end ?? 10
  const gtAppend = chaldeaState.all?.targets.appendSkill.ranges[0]?.end ?? 10

  // Apply a global target field to all servants immediately on change
  const applyGlobal = useCallback((field: 'asc' | 'skill' | 'append', value: number) => {
    setChaldeaState(prev =>
      Object.fromEntries(
        Object.entries(prev).map(([id, s]) => [id, {
          ...s,
          targets: {
            ascension:   { ...s.targets.ascension,   ranges: s.targets.ascension.ranges.map(r => ({ ...r, end: field === 'asc'    ? value : r.end })) },
            skill:       { ...s.targets.skill,       ranges: s.targets.skill.ranges.map(r =>       ({ ...r, end: field === 'skill'  ? value : r.end })) },
            appendSkill: { ...s.targets.appendSkill, ranges: Array.from({ length: 5 }, (_, i) => ({
              start: s.targets.appendSkill.ranges[i]?.start ?? 0,
              end:   field === 'append' ? value : (s.targets.appendSkill.ranges[i]?.end ?? 10),
            }))},
          },
        }])
      )
    )
  }, [setChaldeaState])

  const { ownedCount, doneCount } = useMemo(() => {
    let owned = 0, done = 0
    servants.forEach(s => {
      const st = chaldeaState[s.id]
      if (!st || st.disabled) return
      owned++
      const appends = Array.from({ length: 5 }, (_, i) => st.targets.appendSkill.ranges[i]?.start ?? 0)
      if (
        (st.targets.ascension.ranges[0]?.start ?? 0) >= gtAsc &&
        st.targets.skill.ranges.every(r => r.start >= gtSkill) &&
        appends.every(v => v >= gtAppend)
      ) done++
    })
    return { ownedCount: owned, doneCount: done }
  }, [servants, chaldeaState, gtAsc, gtSkill, gtAppend])

  const toggleRarity = (r: number) =>
    updateView(v => ({ rarities: v.rarities.includes(r) ? v.rarities.filter(x => x !== r) : [...v.rarities, r] }))

  const hasActiveFilter = hasViewFilter(view) || activeEventBonusFilter !== ''
  const clearFilters = () => {
    updateView(() => ({ class: 'all', rarities: [], servantFilter: 'all' }))
    setEventBonusFilter('')
  }

  const filtered = useMemo(() =>
    servants.filter(s => {
      if (selClass !== 'all') {
        let targetClass = s.className as string
        // beastEresh starts with 'beast'; unBeastOlgaMarie contains 'Beast'
        if (targetClass.toLowerCase().includes('beast')) targetClass = 'beast'
        if (selClass !== targetClass) return false
      }
      if (selRarities.length > 0 && !selRarities.includes(Number(s.rarity))) return false
      if (activeEventBonusFilter && !eventBonusIds?.has(s.id)) return false
      const st = chaldeaState[s.id]
      const unowned = st?.disabled ?? true
      if (servantFilter === 'hide-unowned' && unowned) return false
      if (servantFilter === 'only-unowned' && !unowned) return false
      if (servantFilter === 'hide-done' || servantFilter === 'only-done') {
        const appends = Array.from({ length: 5 }, (_, i) => st?.targets.appendSkill.ranges[i]?.start ?? 0)
        const done = !unowned &&
          (st?.targets.ascension.ranges[0]?.start ?? 0) >= gtAsc &&
          (st?.targets.skill.ranges.every(r => r.start >= gtSkill) ?? false) &&
          appends.every(v => v >= gtAppend)
        if (servantFilter === 'hide-done' && done) return false
        if (servantFilter === 'only-done' && !done) return false
      }
      return true
    }),
    [servants, selClass, selRarities, activeEventBonusFilter, eventBonusIds, servantFilter, chaldeaState, gtAsc, gtSkill, gtAppend]
  )

  const sorted = useMemo(() => {
    if (sortMode === 'new') {
      return [...filtered].sort((a, b) => b.collectionNo - a.collectionNo)
    }
    if (sortMode === 'rarity-desc') {
      return [...filtered].sort((a, b) =>
        b.rarity !== a.rarity ? b.rarity - a.rarity : a.collectionNo - b.collectionNo
      )
    }
    if (sortMode === 'rarity-asc') {
      return [...filtered].sort((a, b) =>
        a.rarity !== b.rarity ? a.rarity - b.rarity : a.collectionNo - b.collectionNo
      )
    }
    return filtered
  }, [filtered, sortMode])

  // Handle automatic scroll and filter reset based on URL hash
  useEffect(() => {
    if (!mounted) return

    // Reset processed hash if the hash cleared or changed to non-servant hash
    if (!currentHash.startsWith('#svt-')) {
      processedHash.current = ''
      return
    }

    // Skip if we already highlighted this specific hash to avoid redundant triggers
    // during servant state updates (which change 'sorted' array)
    if (currentHash === processedHash.current) return

    const svtId = parseInt(currentHash.replace('#svt-', ''))
    if (isNaN(svtId)) return

    // Ensure the servant is visible by resetting filters if necessary
    const isVisible = sorted.some(s => s.id === svtId)
    if (!isVisible) {
      const targetExists = servants.some(s => s.id === svtId)
      if (targetExists) {
        setHashOverride(true)
        setEventBonusFilter('')
        return // Effect will re-run after state update
      }
    }

    // Scroll after a short delay to ensure DOM is ready
    const timer = setTimeout(() => {
      const elementId = currentHash.substring(1)
      const el = document.getElementById(elementId)
      if (el) {
        // smooth にしない: 途中の数百枚を描かせると iOS の描画負荷が増える (#126)
        el.scrollIntoView({ behavior: 'auto', block: 'center' })
        el.classList.add('u-highlight')
        processedHash.current = currentHash // Mark as processed
        setTimeout(() => el.classList.remove('u-highlight'), 5000)
      }
    }, 400)
    return () => clearTimeout(timer)
  }, [mounted, servants, sorted, currentHash])

  const handleSetServantState = useCallback(
    (id: string) => (update: (prev: ServantState) => ServantState) => {
      setChaldeaState(prev => ({ ...prev, [id]: update(prev[id]) }))
    },
    [setChaldeaState]
  )

  // 所持の印だけを未所持にする（Lv・宝具Lv と育成計画の値は残す）
  const handleMarkUnowned = useCallback(
    (servantId: number) => {
      markedUnownedRef.current = servantId
      // 小窓は所持済みのカードからしか開けないので、該当の state は必ずある
      handleSetServantState(servantId.toString())(prev => ({ ...prev, disabled: true }))
    },
    [handleSetServantState]
  )

  // 所持の印とスキルの「今」は、保存値を補ったあとの状態（一覧にいる全サーヴァントの ID を持つ）を前の値として書く
  const handleRosterConfirm = useCallback(
    (rows: ServantLevelImportRow[]) => {
      importLevels(rows)
      setChaldeaState(prev => withCurrentSkills(withOwnedServants(prev, rows.map(r => r.id)), rows))
    },
    [importLevels, setChaldeaState]
  )

  const handleWillStartChange = useCallback(
    (id: string) =>
      (target: TargetKey, idx: number, prev: number, next: number): boolean =>
        checkStartChange(id, target, idx, prev, next),
    [checkStartChange]
  )

  const handleOnStartChange = useCallback(
    (id: string) =>
      (target: TargetKey, idx: number, prev: number, next: number) =>
        applyStartChange(id, target, idx, prev, next),
    [applyStartChange]
  )

  const handleCalc = () => {
    // 育成ぶんだけを保存する。クラススコアぶんは読むときに足す。
    const result = computeServantResult(chaldeaState, materials)
    if (safeSetItem(STORAGE_KEYS.MATERIAL_SERVANT_RESULT, JSON.stringify(result)).ok) {
      // 同じ画面の読み手に知らせる（同期の対象外のキーなので未保存の変更にはならない）
      window.dispatchEvent(
        new CustomEvent('ls-sync', { detail: { key: STORAGE_KEYS.MATERIAL_SERVANT_RESULT } })
      )
    }
    router.push('/material/result')
  }

  const globalState = chaldeaState.all ?? DEFAULT_SERVANT_STATE
  const levelEditingServant = levelEditing ? servantsById[levelEditing.servantId.toString()] : undefined

  const showSuggestionBanner =
    mounted &&
    !trackingMode &&
    !trackingDismissed &&
    hasPossessionInput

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
          aside={
            <div className="c-stats">
              <div className="c-stat">
                <div className="c-stat-num">{ownedCount}</div>
                <div className="c-stat-label">所持</div>
              </div>
              <div className="c-stat">
                <div className="c-stat-num green">{doneCount}</div>
                <div className="c-stat-label">育成完了</div>
              </div>
              <div className="c-stat">
                <div className="c-stat-num">{servants.length}</div>
                <div className="c-stat-label">総数</div>
              </div>
            </div>
          }
        >
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/material/class-score"
              className="inline-flex items-center text-xs font-semibold text-primary hover:underline gap-1 bg-primary/10 px-2.5 py-1 rounded-full transition-colors"
            >
              <span>{t('class-score-link', 'クラススコア目標設定')}</span>
              <span>→</span>
            </Link>
            <ServantRosterImport
              servants={servants}
              levels={levels}
              chaldeaState={chaldeaState}
              onConfirm={handleRosterConfirm}
            />
          </div>
        </PageHeader>

        {/* Global target panel */}
        <div className="c-global-panel">
          <div className="c-global-header" onClick={() => setShowGlobal(v => !v)}>
            <span className="c-global-header-title">COMMON TARGET — 共通目標設定</span>
            <div className="c-global-header-line" />
            {trackingMode && (
              <span
                style={{
                  color: 'var(--red)',
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: '0.05em',
                  marginRight: 8,
                }}
                title="育成記録モード ON"
              >
                ● REC
              </span>
            )}
            <span className="c-global-note">再臨 {gtAsc} ／ スキル {gtSkill} ／ アペンド {gtAppend}</span>
            <span className={`c-global-chevron${showGlobal ? ' open' : ''}`}>▼</span>
          </div>
          {showGlobal && (
            <div className="c-global-body">
              <span className="c-global-label">霊基再臨 目標</span>
              <div className="c-global-row">
                <select
                  className="c-global-dd"
                  value={gtAsc}
                  onChange={e => applyGlobal('asc', Number(e.target.value))}
                >
                  {[0, 1, 2, 3, 4].map(v => <option key={v} value={v}>{v}</option>)}
                </select>
                <span className="c-global-note">段階</span>
              </div>
              <span className="c-global-label">スキル 目標</span>
              <div className="c-global-row">
                <select
                  className="c-global-dd"
                  value={gtSkill}
                  onChange={e => applyGlobal('skill', Number(e.target.value))}
                >
                  {Array.from({ length: 10 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                </select>
                <span className="c-global-note">全スキル共通</span>
              </div>
              <span className="c-global-label">アペンド 目標</span>
              <div className="c-global-row">
                <select
                  className="c-global-dd"
                  value={gtAppend}
                  onChange={e => applyGlobal('append', Number(e.target.value))}
                >
                  {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                </select>
                <span className="c-global-note">全アペンド共通</span>
              </div>
              <span className="c-global-label">育成記録モード</span>
              <div className="c-global-row" style={{ alignItems: 'center', gap: 10 }}>
                <Switch
                  checked={trackingMode}
                  onCheckedChange={(v) => {
                    setTrackingMode(v)
                    if (v) setTrackingDismissed(true)
                  }}
                  aria-label="育成記録モード"
                />
                <span className="c-global-note">
                  {trackingMode ? 'ON: 現在値変更で所持数を増減します' : 'OFF: 現在値変更は所持数に影響しません'}
                </span>
                <Tooltip>
                  <TooltipTrigger
                    render={<button type="button" aria-label="ヘルプ" />}
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: '50%',
                      border: '1px solid var(--border, #555)',
                      background: 'transparent',
                      color: 'inherit',
                      cursor: 'help',
                      fontSize: 11,
                      lineHeight: 1,
                    }}
                  >
                    ?
                  </TooltipTrigger>
                  <TooltipContent>
                    <div style={{ maxWidth: 240, fontSize: 11, lineHeight: 1.5 }}>
                      {t('tracking-mode-tooltip', 'ON 時、現在値を変更すると所持数を自動で増減します。')}
                    </div>
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
          )}
        </div>

        {/* Tracking mode suggestion banner */}
        {showSuggestionBanner && (
          <div
            style={{
              border: '1px solid var(--border, #444)',
              borderRadius: 8,
              padding: '10px 12px',
              margin: '8px 0',
              background: 'var(--card, #1a1a1a)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: 1, fontSize: 13 }}>
              セットアップが進んでいるようです。今後の現在値変更で所持数を自動で増減する「育成記録モード」をオンにしますか？
            </div>
            <button
              type="button"
              onClick={() => {
                setTrackingMode(true)
                setTrackingDismissed(true)
              }}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: '1px solid var(--border, #555)',
                background: 'var(--primary, #4a6fa5)',
                color: 'var(--primary-foreground, #fff)',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              ON にする
            </button>
            <button
              type="button"
              onClick={() => setTrackingDismissed(true)}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: '1px solid var(--border, #555)',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              今はやめておく
            </button>
          </div>
        )}

        {/* Filter bar */}
        <div className="c-filter-bar">
          <div className="c-filter-group" style={{ flexWrap: 'wrap', gap: 8 }}>
            {CLASS_LIST.map(cls => {
              const iconUrl = cls.id !== 'all' ? getClassIconUrl(cls.id, 5) : ''
              const isActive = selClass === cls.id
              return (
                <button
                  key={cls.id}
                  className={`c-class-tab${isActive ? ' active' : ''}`}
                  style={isActive ? { borderColor: cls.color } : {}}
                  onClick={() => setSelClass(cls.id)}
                  title={cls.label}
                >
                  {iconUrl ? (
                    <Image
                      src={iconUrl}
                      alt={cls.label}
                      width={24}
                      height={24}
                      style={{ objectFit: 'contain', opacity: isActive ? 1 : 0.55 }}
                    />
                  ) : (
                    <span className="c-tab-abbr" style={isActive ? { color: cls.color } : {}}>{cls.abbr}</span>
                  )}
                  <span className="c-tab-label">{cls.label}</span>
                </button>
              )
            })}
          </div>

          <div className="c-filter-sep" />

          <div className="c-filter-group">
            {[5, 4, 3, 2, 1].map(r => (
              <button
                key={r}
                className={`c-rarity-btn${selRarities.includes(r) ? ' active' : ''}`}
                onClick={() => toggleRarity(r)}
              >
                {'★'.repeat(r)}
              </button>
            ))}
          </div>

          <div className="c-filter-right">
            {activeEvents.length > 0 && (
              <select
                className={`c-filter-select${activeEventBonusFilter ? ' active' : ''}`}
                aria-label={t('event-bonus-filter', 'イベント対象')}
                value={activeEventBonusFilter}
                onChange={e => setEventBonusFilter(e.target.value)}
              >
                <option value="">{t('event-bonus-filter', 'イベント対象')}</option>
                <option value="all">
                  {t('event-bonus-all', 'ボーナス対象すべて（{{count}}）', { count: eventBonusIdsByValue.get('all')?.size ?? 0 })}
                </option>
                {activeEvents.length === 1
                  ? eventBonusOptions(activeEvents[0])
                  : activeEvents.map(e => (
                    <optgroup key={e.eventId} label={eventLabel(e)}>
                      <option value={`event:${e.eventId}`}>
                        {t('event-bonus-event-all', 'このイベントの対象すべて（{{count}}）', { count: e.servantIds.size })}
                      </option>
                      {eventBonusOptions(e)}
                    </optgroup>
                  ))}
              </select>
            )}
            <select
              className={`c-filter-select${sortMode !== 'collectionNo' ? ' active' : ''}`}
              value={sortMode}
              onChange={e => setSortMode(e.target.value as ServantSortMode)}
            >
              <option value="collectionNo">図鑑No.順</option>
              <option value="new">新しい順</option>
              <option value="rarity-desc">レアリティ↓</option>
              <option value="rarity-asc">レアリティ↑</option>
            </select>
            <select
              ref={servantFilterRef}
              className={`c-filter-select${servantFilter !== 'all' ? ' active' : ''}`}
              value={servantFilter}
              onChange={e => setServantFilter(e.target.value as ServantFilter)}
            >
              <option value="all">全表示</option>
              <option value="hide-unowned">未所持を隠す</option>
              <option value="only-unowned">未所持のみ</option>
              <option value="hide-done">育成完了を隠す</option>
              <option value="only-done">育成完了のみ</option>
            </select>
            {hasActiveFilter && clearButton}
          </div>
        </div>

        {/* Servant grid */}
        {filtered.length === 0 ? (
          <div className="c-empty">
            <div className="c-empty-icon">◎</div>
            <div className="c-empty-msg">条件に一致するサーヴァントはいません</div>
            {hasActiveFilter && clearButton}
          </div>
        ) : (
          <>
            <div className="c-servant-hint">{t('owned-card-gesture-hint', 'タップ:+1 ／ 右クリック・長押し:-1')}</div>
            <div className="c-servant-grid">
              {sorted.map(s => (
                <ServantCard
                  key={s.id}
                  servant={s}
                  state={chaldeaState[s.id] ?? DEFAULT_SERVANT_STATE}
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
        )}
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

      {/* Fixed calculate footer */}
      <div className="c-calc-footer">
        <button className="c-calc-btn" onClick={handleCalc}>
          <span className="c-calc-btn-en">CALCULATE MATERIALS</span>
          <span className="c-calc-btn-jp">必要な素材を計算する</span>
        </button>
      </div>
    </div>
  )
}
