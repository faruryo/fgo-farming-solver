'use client'

import Image from 'next/image'
import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { CLASS_LIST, type ClassId } from '../../../constants/classes'
import type { ChaldeaState, ServantState } from '../../../hooks/create-chaldea-state'
import type { ServantNpStatus } from '../../../hooks/use-servant-np'
import type { ActiveEventBonuses, EventBonusGroup } from '../../../lib/event-bonus'
import { getClassIconUrl } from '../../../lib/get-class-icon-url'
import type { NpTypeFilter, ServantFilter, ServantSortMode } from '../../../lib/material-view'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function applyGlobalTargetToState(
  prev: ChaldeaState,
  field: 'asc' | 'skill' | 'append',
  value: number,
): ChaldeaState {
  const updateServant = (s: ServantState): ServantState => ({
    ...s,
    targets: {
      ascension: {
        ...s.targets.ascension,
        ranges: s.targets.ascension.ranges.map((r) => ({ ...r, end: field === 'asc' ? value : r.end })),
      },
      skill: {
        ...s.targets.skill,
        ranges: s.targets.skill.ranges.map((r) => ({ ...r, end: field === 'skill' ? value : r.end })),
      },
      appendSkill: {
        ...s.targets.appendSkill,
        ranges: Array.from({ length: 5 }, (_, i) => ({
          start: s.targets.appendSkill.ranges.at(i)?.start ?? 0,
          end: field === 'append' ? value : (s.targets.appendSkill.ranges.at(i)?.end ?? 10),
        })),
      },
    },
  })
  return Object.fromEntries(Object.entries(prev).map(([id, s]) => [id, updateServant(s)]))
}

export const MaterialStatsAside = ({
  ownedCount,
  doneCount,
  totalCount,
}: {
  ownedCount: number
  doneCount: number
  totalCount: number
}) => (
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
      <div className="c-stat-num">{totalCount}</div>
      <div className="c-stat-label">総数</div>
    </div>
  </div>
)

type GlobalTargetPanelProps = {
  showGlobal: boolean
  onToggleShow: () => void
  gtAsc: number
  gtSkill: number
  gtAppend: number
  applyGlobal: (field: 'asc' | 'skill' | 'append', value: number) => void
  trackingMode: boolean
  setTrackingMode: (v: boolean) => void
  setTrackingDismissed: (v: boolean) => void
}

const TrackingModeRow = ({
  trackingMode,
  setTrackingMode,
  setTrackingDismissed,
}: Pick<GlobalTargetPanelProps, 'trackingMode' | 'setTrackingMode' | 'setTrackingDismissed'>) => {
  const { t } = useTranslation('material')
  return (
    <>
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
    </>
  )
}

export const GlobalTargetPanel = (props: GlobalTargetPanelProps) => {
  const { showGlobal, onToggleShow, gtAsc, gtSkill, gtAppend, applyGlobal, trackingMode } = props
  return (
    <div className="c-global-panel">
      <div className="c-global-header" onClick={onToggleShow}>
        <span className="c-global-header-title">COMMON TARGET — 共通目標設定</span>
        <div className="c-global-header-line" />
        {trackingMode && (
          <span
            style={{ color: 'var(--red)', fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', marginRight: 8 }}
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
            <select className="c-global-dd" value={gtAsc} onChange={(e) => applyGlobal('asc', Number(e.target.value))}>
              {[0, 1, 2, 3, 4].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            <span className="c-global-note">段階</span>
          </div>
          <span className="c-global-label">スキル 目標</span>
          <div className="c-global-row">
            <select className="c-global-dd" value={gtSkill} onChange={(e) => applyGlobal('skill', Number(e.target.value))}>
              {Array.from({ length: 10 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
            </select>
            <span className="c-global-note">全スキル共通</span>
          </div>
          <span className="c-global-label">アペンド 目標</span>
          <div className="c-global-row">
            <select className="c-global-dd" value={gtAppend} onChange={(e) => applyGlobal('append', Number(e.target.value))}>
              {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
            </select>
            <span className="c-global-note">全アペンド共通</span>
          </div>
          <TrackingModeRow
            trackingMode={trackingMode}
            setTrackingMode={props.setTrackingMode}
            setTrackingDismissed={props.setTrackingDismissed}
          />
        </div>
      )}
    </div>
  )
}

export const TrackingSuggestionBanner = ({
  onEnable,
  onDismiss,
}: {
  onEnable: () => void
  onDismiss: () => void
}) => (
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
      onClick={onEnable}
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
      onClick={onDismiss}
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
)

const EventBonusFilterSelect = ({
  activeEvents,
  activeEventBonusFilter,
  eventBonusIdsByValue,
  onChange,
}: {
  activeEvents: ActiveEventBonuses[]
  activeEventBonusFilter: string
  eventBonusIdsByValue: Map<string, Set<number>>
  onChange: (value: string) => void
}) => {
  const { t } = useTranslation('material')
  const eventBonusLabel = (g: Pick<EventBonusGroup, 'damage' | 'bond'>) =>
    [
      g.damage ? t('event-bonus-damage', '特攻{{value}}%', { value: g.damage }) : null,
      g.bond ? t('event-bonus-bond', '絆+{{value}}%', { value: g.bond }) : null,
    ].filter(Boolean).join(t('event-bonus-separator', '・'))
  const eventLabel = (e: ActiveEventBonuses) => {
    const name = e.eventName?.split('\n')[0]
    if (!name) return t('event-bonus-event-id', 'イベント {{id}}', { id: e.eventId })
    return name.length > 24 ? t('event-bonus-event-name-truncated', '{{name}}…', { name: name.slice(0, 24) }) : name
  }
  const eventBonusOptions = (e: ActiveEventBonuses) =>
    e.groups.map((g) => (
      <option key={g.key} value={g.key}>
        {t('event-bonus-option', '{{label}}（{{count}}）', { label: eventBonusLabel(g), count: g.servantIds.size })}
      </option>
    ))

  return (
    <select
      className={`c-filter-select${activeEventBonusFilter ? ' active' : ''}`}
      aria-label={t('event-bonus-filter', 'イベント対象')}
      value={activeEventBonusFilter}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{t('event-bonus-filter', 'イベント対象')}</option>
      <option value="all">
        {t('event-bonus-all', 'ボーナス対象すべて（{{count}}）', { count: eventBonusIdsByValue.get('all')?.size ?? 0 })}
      </option>
      {activeEvents.length === 1
        ? eventBonusOptions(activeEvents[0])
        : activeEvents.map((e) => (
          <optgroup key={e.eventId} label={eventLabel(e)}>
            <option value={`event:${e.eventId}`}>
              {t('event-bonus-event-all', 'このイベントの対象すべて（{{count}}）', { count: e.servantIds.size })}
            </option>
            {eventBonusOptions(e)}
          </optgroup>
        ))}
    </select>
  )
}

export type MaterialFilterBarProps = {
  selClass: ClassId
  setSelClass: (c: ClassId) => void
  selRarities: number[]
  toggleRarity: (r: number) => void
  activeEvents: ActiveEventBonuses[]
  activeEventBonusFilter: string
  eventBonusIdsByValue: Map<string, Set<number>>
  setEventBonusFilter: (v: string) => void
  sortMode: ServantSortMode
  setSortMode: (m: ServantSortMode) => void
  servantFilter: ServantFilter
  setServantFilter: (f: ServantFilter) => void
  servantFilterRef: RefObject<HTMLSelectElement | null>
  npLv: number
  setNpLv: (v: number) => void
  npType: NpTypeFilter
  setNpType: (v: NpTypeFilter) => void
  npStatus: ServantNpStatus
  hasActiveFilter: boolean
  clearButton: React.ReactNode
}

const ClassFilterTabs = ({
  selClass,
  setSelClass,
}: {
  selClass: ClassId
  setSelClass: (c: ClassId) => void
}) => (
  <div className="c-filter-group" style={{ flexWrap: 'wrap', gap: 8 }}>
    {CLASS_LIST.map((cls) => {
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
)

const SortSelect = ({ sortMode, setSortMode }: Pick<MaterialFilterBarProps, 'sortMode' | 'setSortMode'>) => {
  const { t } = useTranslation('material')
  return (
    <select
      className={`c-filter-select${sortMode !== 'collectionNo' ? ' active' : ''}`}
      value={sortMode}
      onChange={(e) => setSortMode(e.target.value as ServantSortMode)}
    >
      <option value="collectionNo">{t('sort-collection-no', '図鑑No.順')}</option>
      <option value="new">{t('sort-new', '新しい順')}</option>
      <option value="rarity-desc">{t('sort-rarity-desc', 'レアリティ↓')}</option>
      <option value="rarity-asc">{t('sort-rarity-asc', 'レアリティ↑')}</option>
      <option value="np-lv-desc">{t('sort-np-lv-desc', '宝具Lv↓')}</option>
      <option value="np-lv-asc">{t('sort-np-lv-asc', '宝具Lv↑')}</option>
      <option value="lv-desc">{t('sort-lv-desc', 'Lv↓')}</option>
      <option value="lv-asc">{t('sort-lv-asc', 'Lv↑')}</option>
      <option value="fou-desc">{t('sort-fou-desc', 'フォウくん(ATK)↓')}</option>
      <option value="fou-asc">{t('sort-fou-asc', 'フォウくん(ATK)↑')}</option>
    </select>
  )
}

const ServantStateSelect = ({
  servantFilter,
  setServantFilter,
  servantFilterRef,
}: Pick<MaterialFilterBarProps, 'servantFilter' | 'setServantFilter' | 'servantFilterRef'>) => {
  const { t } = useTranslation('material')
  return (
    <select
      ref={servantFilterRef}
      className={`c-filter-select${servantFilter !== 'all' ? ' active' : ''}`}
      value={servantFilter}
      onChange={(e) => setServantFilter(e.target.value as ServantFilter)}
    >
      <option value="all">{t('state-filter-all', '全表示')}</option>
      <option value="hide-unowned">{t('state-filter-hide-unowned', '未所持を隠す')}</option>
      <option value="only-unowned">{t('state-filter-only-unowned', '未所持のみ')}</option>
      <option value="hide-done">{t('state-filter-hide-done', '育成完了を隠す')}</option>
      <option value="only-done">{t('state-filter-only-done', '育成完了のみ')}</option>
      <option value="level-missing">{t('state-filter-level-missing', 'Lv・宝具Lvが未入力のみ')}</option>
    </select>
  )
}

const NpFilterSelects = ({
  npLv,
  setNpLv,
  npType,
  setNpType,
  npStatus,
}: Pick<MaterialFilterBarProps, 'npLv' | 'setNpLv' | 'npType' | 'setNpType' | 'npStatus'>) => {
  const { t } = useTranslation('material')
  return (
    <>
      <select
        className={`c-filter-select${npLv !== 0 ? ' active' : ''}`}
        aria-label={t('np-lv-filter', '宝具Lv')}
        value={npLv}
        onChange={(e) => setNpLv(Number(e.target.value))}
      >
        <option value={0}>{t('np-lv-filter', '宝具Lv')}</option>
        {[1, 2, 3, 4, 5].map((v) => (
          <option key={v} value={v}>{t('np-lv-filter-option', '宝具Lv {{npLv}}', { npLv: v })}</option>
        ))}
      </select>
      <select
        className={`c-filter-select${npType !== 'all' ? ' active' : ''}`}
        aria-label={t('np-type-filter', '宝具の種類')}
        value={npType}
        onChange={(e) => setNpType(e.target.value as NpTypeFilter)}
      >
        <option value="all">{t('np-type-filter', '宝具の種類')}</option>
        <option value="aoe">{t('np-type-aoe', '全体宝具')}</option>
        <option value="single">{t('np-type-single', '単体宝具')}</option>
        <option value="support">{t('np-type-support', '補助宝具')}</option>
      </select>
      {npType !== 'all' && (npStatus === 'loading' || npStatus === 'error') && (
        <span role="status" className="c-global-note self-center">
          {npStatus === 'loading'
            ? t('np-type-loading', '宝具の種類を読み込み中です')
            : t('np-type-failed', '宝具の種類を読み込めないので、絞り込まずに出しています')}
        </span>
      )}
    </>
  )
}

export const MaterialFilterBar = ({ servantFilterRef, ...props }: MaterialFilterBarProps) => (
  <div className="c-filter-bar">
    <ClassFilterTabs selClass={props.selClass} setSelClass={props.setSelClass} />

    <div className="c-filter-sep" />

    <div className="c-filter-group">
      {[5, 4, 3, 2, 1].map((r) => (
        <button
          key={r}
          className={`c-rarity-btn${props.selRarities.includes(r) ? ' active' : ''}`}
          onClick={() => props.toggleRarity(r)}
        >
          {'★'.repeat(r)}
        </button>
      ))}
    </div>

    <div className="c-filter-right">
      {props.activeEvents.length > 0 && (
        <EventBonusFilterSelect
          activeEvents={props.activeEvents}
          activeEventBonusFilter={props.activeEventBonusFilter}
          eventBonusIdsByValue={props.eventBonusIdsByValue}
          onChange={props.setEventBonusFilter}
        />
      )}
      <SortSelect sortMode={props.sortMode} setSortMode={props.setSortMode} />
      <ServantStateSelect
        servantFilter={props.servantFilter}
        setServantFilter={props.setServantFilter}
        servantFilterRef={servantFilterRef}
      />
      <NpFilterSelects
        npLv={props.npLv}
        setNpLv={props.setNpLv}
        npType={props.npType}
        setNpType={props.setNpType}
        npStatus={props.npStatus}
      />
      {props.hasActiveFilter && props.clearButton}
    </div>
  </div>
)
