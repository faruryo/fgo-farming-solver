'use client'

import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { EventPlannerEvent } from '../../lib/master-data/types'
import type { StockItemInfo } from '../../lib/effective-shortfall'
import {
  calcBoxLayer,
  computeShortfall,
  computeRosterImpact,
  computeBoxFillRows,
  reverseCalcBoxes,
  runEventSolver,
  applyDropBonus,
  allocateSelectItems,
  lapPatternsByQuest,
  lastPlannedBox,
  type BoxLayerResult,
  type RosterImpactResult,
  type BoxFillResult,
  type EventSolverResult,
} from '../../lib/event-plan'
import { useEffectiveShortfall } from '../../hooks/use-effective-shortfall'
import { EventPlanResultCard } from './EventPlanResultCard'
import { BoxLapEfficiency } from './BoxLapEfficiency'
import { EventPurposeIndicator } from './EventPurposeIndicator'
import { ApBudgetInputs, useApBudgetProfile } from './ApBudget'
import { computeApBudget, computeFruitAp } from '../../lib/ap-budget'
import { DropBonusInputs } from './DropBonusInputs'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { recordOrEmpty, useLocalStorage } from '../../hooks/use-local-storage'

interface Props {
  event: EventPlannerEvent
  /** 在庫基準を決める素材の分類（周回目的が「新規サーヴァントに備える」のときに使う）。 */
  items?: readonly StockItemInfo[]
  /** 交換所の品目の atlasId → 素材1個の AP 換算値（通貨が足りないときに買う順を決める）。 */
  shopApPrices?: Readonly<Record<number, number>>
}

type InputMode = 'roster' | 'boxes' | 'items'

const INPUT_MODES: readonly InputMode[] = ['roster', 'boxes', 'items']

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
/** 入力欄の文字列として読める 0 以上の数（空欄を含む）。 */
const isCountText = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Number(v)) && Number(v) >= 0

/**
 * 端末に保存した、このイベントの入力を読む。保存値は信用せず、項目ごとに壊れていれば今までの初期値にする。
 * mode は未保存（または不正）なら undefined で、呼び出し側が育成計画の有無から決める。
 */
export const readBoxPlan = (raw: unknown, maxBoxes: number, unlimitedBoxes: boolean) => {
  const r = isRecord(raw) ? raw : {}
  const target = isCount(r.targetBoxes) ? r.targetBoxes : maxBoxes
  return {
    mode: INPUT_MODES.find(m => m === r.mode),
    targetBoxes: unlimitedBoxes ? Math.floor(target) : Math.min(maxBoxes, target),
    ownedCurrency: isCount(r.ownedCurrency) ? r.ownedCurrency : 0,
    openedBoxes: isCount(r.openedBoxes) ? Math.floor(r.openedBoxes) : 0,
    manualDropPerRun: isCountText(r.manualDropPerRun) ? r.manualDropPerRun : '',
    itemDemandInput: Object.fromEntries(
      Object.entries(isRecord(r.itemDemandInput) ? r.itemDemandInput : {}).filter(([, v]) => isCountText(v)),
    ) as Record<string, string>,
    // Map は JSON にできないので、保存は { 通貨の atlasId: +N } の object で持つ。
    bonus: new Map<number, number>(
      Object.entries(isRecord(r.bonus) ? r.bonus : {}).flatMap(([id, n]) =>
        Number.isInteger(Number(id)) && isCount(n) ? [[Number(id), Math.floor(n)] as [number, number]] : [],
      ),
    ),
  }
}

/**
 * 直接指定モードで選べる素材候補 (通常箱の確定報酬の atlasId を集約)。
 * rareRewards（サーヴァント・聖杯・伝承結晶など一発もの）は周回計画の対象外なので除外する。
 * 交換所の品目はボックス計画で扱わないので含めない。
 */
export const collectSelectableItems = (event: EventPlannerEvent): { id: number; name: string; icon?: string }[] => {
  const map = new Map<number, { name: string; icon?: string }>()
  for (const box of event.lotteries) {
    for (const c of box.contents) {
      if (!map.has(c.itemId)) map.set(c.itemId, { name: c.name, icon: c.icon })
    }
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a - b)
    .map(([id, meta]) => ({ id, ...meta }))
}

/** 未選択は育成計画があれば roster・無ければ boxes。保存値が roster でも育成計画が無ければ boxes で表示する（保存値は触らない）。 */
const effectiveMode = (saved: InputMode | undefined, hasRoster: boolean): InputMode => {
  const preferred = saved ?? 'roster'
  return preferred === 'roster' && !hasRoster ? 'boxes' : preferred
}

/**
 * このイベントの入力を端末から読み書きする。開いただけでは書かず、書き込みは前の値に重ねる関数形で行う
 * （マウント時の読み込みと競合して保存値が消えないように）。
 * edit は、update が返した項目だけを書き換える（ほかの項目・ほかのイベントは変えない）。
 */
const useBoxPlan = (eventId: number, maxBoxes: number, unlimitedBoxes: boolean) => {
  const key = String(eventId)
  const [stored, setStored] = useLocalStorage<Record<string, unknown>>(STORAGE_KEYS.EVENTS_BOX_PLAN, {}, {
    lazyWrite: true,
    onGet: recordOrEmpty,
  })
  const plan = useMemo(() => readBoxPlan(new Map(Object.entries(stored)).get(key), maxBoxes, unlimitedBoxes), [stored, key, maxBoxes, unlimitedBoxes])
  const edit = (update: (cur: Record<string, unknown>) => Record<string, unknown>) =>
    setStored(prev => {
      const cur = new Map(Object.entries(prev)).get(key)
      const base = isRecord(cur) ? cur : {}
      return { ...prev, [key]: { ...base, ...update(base) } }
    })
  return { plan, edit }
}

// QP は億単位になり表の幅を押し広げるので、大きな数は「14.5億」の形に縮める。
const fmtCount = (n: number) =>
  n >= 100_000 ? n.toLocaleString('ja-JP', { notation: 'compact', maximumFractionDigits: 1 }) : n.toLocaleString('ja-JP')

type PlannerEdit = (update: (cur: Record<string, unknown>) => Record<string, unknown>) => void

const ModeSelectorCard: React.FC<{
  hasRoster: boolean
  inputMode: InputMode
  setInputMode: (mode: InputMode) => void
  purpose: ReturnType<typeof useEffectiveShortfall>['purpose']
  materialsLoading: boolean
  rosterError: boolean
}> = ({ hasRoster, inputMode, setInputMode, purpose, materialsLoading, rosterError }) => {
  const { t } = useTranslation('events')
  return (
    <div className="rounded-lg p-4 flex flex-col gap-3" style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}>
      <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>{t('入力モード')}</p>
      <div className="flex gap-2 flex-wrap">
        {hasRoster && (
          <Button size="sm" variant={inputMode === 'roster' ? 'default' : 'outline'} className="text-xs" onClick={() => setInputMode('roster')}>
            {t('育成ロスター')}
          </Button>
        )}
        <Button size="sm" variant={inputMode === 'boxes' ? 'default' : 'outline'} className="text-xs" onClick={() => setInputMode('boxes')}>
          {t('箱数指定')}
        </Button>
        <Button size="sm" variant={inputMode === 'items' ? 'default' : 'outline'} className="text-xs" onClick={() => setInputMode('items')}>
          {t('欲しい素材指定')}
        </Button>
      </div>
      {!hasRoster && <p className="text-xs" style={{ color: 'var(--text3)' }}>{t('ロスター未設定時の説明')}</p>}
      {inputMode === 'roster' && <EventPurposeIndicator purpose={purpose} />}
      {inputMode === 'roster' && materialsLoading && <p className="text-xs" style={{ color: 'var(--text3)' }}>{t('素材データ読み込み中')}</p>}
      {inputMode === 'roster' && rosterError && (
        <p className="text-xs" style={{ color: 'var(--red)' }}>
          {t('event-roster-material-error', '育成素材データの一部を取得できませんでした。時間をおいて再読み込みしてください。')}
        </p>
      )}
    </div>
  )
}

const ItemDemandCard: React.FC<{
  selectableItems: { id: number; name: string; icon?: string }[]
  itemDemandInput: Record<string, string>
  edit: PlannerEdit
  hasReverseResult: boolean
  boxesToOpen: number
}> = ({ selectableItems, itemDemandInput, edit, hasReverseResult, boxesToOpen }) => {
  const { t } = useTranslation('events')
  return (
    <div className="rounded-lg p-4 flex flex-col gap-3" style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}>
      <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>{t('欲しい素材の個数')}</p>
      <p className="text-xs" style={{ color: 'var(--text3)' }}>{t('欲しい素材説明')}</p>
      <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
        {selectableItems.map(({ id, name, icon }) => (
          <div key={id} className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              {icon && (
                <img src={icon} alt={name} className="w-5 h-5 object-contain flex-shrink-0" onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
              )}
              <span className="text-xs truncate" style={{ color: 'var(--text2)' }}>{name || `#${id}`}</span>
            </div>
            <Input
              type="number"
              min={0}
              value={itemDemandInput[String(id)] ?? ''}
              onChange={e =>
                edit(cur => ({
                  itemDemandInput: { ...(isRecord(cur.itemDemandInput) ? cur.itemDemandInput : {}), [String(id)]: e.target.value },
                }))
              }
              className="w-24 text-sm flex-shrink-0"
              placeholder="0"
            />
          </div>
        ))}
      </div>
      {hasReverseResult && (
        <p className="text-xs" style={{ color: 'var(--text3)' }}>{t('逆算結果説明', { boxes: boxesToOpen })}</p>
      )}
    </div>
  )
}

const CurrencyAndOpenedCard: React.FC<{
  currency: EventPlannerEvent['currency']
  ownedCurrency: number
  openedBoxes: number
  edit: PlannerEdit
}> = ({ currency, ownedCurrency, openedBoxes, edit }) => {
  const { t } = useTranslation('events')
  return (
    <div className="rounded-lg p-4 flex flex-col gap-3" style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}>
      <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>{t('所持通貨')}</p>
      <div className="flex items-center gap-2">
        {currency.icon && (
          <img src={currency.icon} alt={currency.name} className="w-6 h-6" onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
        )}
        <Input
          type="number"
          min={0}
          value={ownedCurrency}
          onChange={e => edit(() => ({ ownedCurrency: Math.max(0, Number(e.target.value)) }))}
          className="w-28 text-sm"
          placeholder="0"
        />
        <span className="text-xs" style={{ color: 'var(--text3)' }}>{currency.name}</span>
      </div>
      <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>{t('今開けた箱数')}</p>
      <div className="flex items-center gap-2">
        <Input
          type="number"
          min={0}
          value={openedBoxes}
          onChange={e => edit(() => ({ openedBoxes: Math.max(0, Math.floor(Number(e.target.value))) }))}
          className="w-28 text-sm"
          placeholder="0"
        />
        <span className="text-xs" style={{ color: 'var(--text3)' }}>{t('箱')}</span>
      </div>
    </div>
  )
}

const ManualDropCard: React.FC<{
  event: EventPlannerEvent
  manualDropPerRun: string
  edit: PlannerEdit
}> = ({ event, manualDropPerRun, edit }) => {
  const { t } = useTranslation('events')
  return (
    <div className="rounded-lg p-4 flex flex-col gap-3" style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}>
      <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>{t('手入力ドロップ')}</p>
      <p className="text-xs" style={{ color: 'var(--text3)' }}>{t('手入力ドロップ説明')}</p>
      <div className="flex flex-col gap-1">
        <Label className="text-xs">
          {event.farmingNodes[0]?.name ?? t('周回ノード')} — {event.currency.name} / {t('1周')}
        </Label>
        <Input
          type="number"
          min={0}
          step={0.1}
          value={manualDropPerRun}
          onChange={e => edit(() => ({ manualDropPerRun: e.target.value }))}
          className="w-28 text-sm"
          placeholder="54.0"
        />
      </div>
    </div>
  )
}

const BoxFillItemCell: React.FC<{ atlasId: number; boxFillItems: Map<number, { name: string; icon?: string }> }> = ({
  atlasId,
  boxFillItems,
}) => {
  const entry = boxFillItems.get(atlasId)
  const name = entry?.name || `#${atlasId}`
  return (
    <div className="flex items-center gap-1 min-w-0">
      {entry?.icon && (
        <img src={entry.icon} alt="" className="w-5 h-5 object-contain flex-shrink-0" onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
      )}
      <span className="truncate max-w-[6.5rem] sm:max-w-none">{name}</span>
    </div>
  )
}

const BoxFillBoxesCell: React.FC<{
  boxesToFill: number | null
  name: string
  targetBoxes: number
  onSelectBoxes: (boxes: number) => void
}> = ({ boxesToFill, name, targetBoxes, onSelectBoxes }) => {
  const { t } = useTranslation('events')
  if (boxesToFill === null) {
    return <span style={{ color: 'var(--text3)' }}>{t('box-fill-unreachable', '箱だけでは埋まらない')}</span>
  }
  return (
    <Button
      size="sm"
      variant={targetBoxes === boxesToFill ? 'default' : 'outline'}
      className="h-7 px-2 text-xs tabular-nums"
      aria-pressed={targetBoxes === boxesToFill}
      aria-label={t('box-fill-select', '{{name}}の不足を埋める{{count}}箱を目標箱数にする', { name, count: boxesToFill })}
      onClick={() => onSelectBoxes(boxesToFill)}
    >
      {t('box-fill-boxes', '{{count}}箱', { count: boxesToFill })}
    </Button>
  )
}

const BoxFillGainedCell: React.FC<{ gained: number; filled: boolean }> = ({ gained, filled }) => {
  const { t } = useTranslation('events')
  return (
    <>
      {fmtCount(gained)}
      {filled && (
        <span className="block whitespace-nowrap font-semibold" style={{ color: 'var(--gold)' }}>
          ✓ {t('box-fill-filled', '解消')}
        </span>
      )}
    </>
  )
}

const BoxFillTicketGroupRows: React.FC<{
  group: BoxFillResult['ticketGroups'][number]
  ticketLabel: string
  boxFillItems: Map<number, { name: string; icon?: string }>
  targetBoxes: number
  onSelectBoxes: (boxes: number) => void
}> = ({ group, ticketLabel, boxFillItems, targetBoxes, onSelectBoxes }) => (
  <>
    <tr className="text-right" style={{ borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
      <td className="text-left pr-2 py-1 font-semibold"><div className="max-w-[6.5rem] sm:max-w-none">{ticketLabel}</div></td>
      <td className="px-1 py-1"><BoxFillBoxesCell boxesToFill={group.boxesToFill} name={ticketLabel} targetBoxes={targetBoxes} onSelectBoxes={onSelectBoxes} /></td>
      <td className="px-1 py-1 tabular-nums">{fmtCount(group.totalDeficit)}</td>
      <td className="px-1 py-1 tabular-nums">{group.perBox === null ? '—' : fmtCount(group.perBox)}</td>
      <td className="pl-1 py-1 tabular-nums"><BoxFillGainedCell gained={group.gained} filled={group.filled} /></td>
    </tr>
    {group.items.map(item => (
      <tr key={item.atlasId} className="text-right" style={{ color: 'var(--text2)' }}>
        <td className="text-left pl-2 pr-1 py-1"><BoxFillItemCell atlasId={item.atlasId} boxFillItems={boxFillItems} /></td>
        <td />
        <td className="px-1 py-1 tabular-nums">{fmtCount(item.deficit)}</td>
        <td colSpan={2} />
      </tr>
    ))}
  </>
)

const BoxFillTableCard: React.FC<{
  boxFill: BoxFillResult
  boxFillItems: Map<number, { name: string; icon?: string }>
  targetBoxes: number
  plannedTargetBoxes: number
  onSelectBoxes: (boxes: number) => void
}> = ({ boxFill, boxFillItems, targetBoxes, plannedTargetBoxes, onSelectBoxes }) => {
  const { t } = useTranslation('events')
  const boxFillName = (atlasId: number) => boxFillItems.get(atlasId)?.name || `#${atlasId}`
  const ticketLabel = t('box-fill-ticket-group', '交換券で選べる素材')

  return (
    <div className="rounded-lg p-4 flex flex-col gap-3" style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}>
      <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
        {t('box-fill-heading', '箱で埋まる不足素材（少ない箱で埋まる順）')}
      </p>
      {(boxFill.rows.length > 0 || boxFill.ticketGroups.length > 0) && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-right" style={{ color: 'var(--text3)' }}>
                <th className="text-left font-normal pr-2 py-1">{t('box-fill-col-item', '素材')}</th>
                <th className="font-normal px-1 py-1">{t('box-fill-col-boxes', '埋まる箱数')}</th>
                <th className="font-normal px-1 py-1">{t('box-fill-col-deficit', '不足')}</th>
                <th className="font-normal px-1 py-1 whitespace-nowrap">{t('box-fill-col-per-box', '1箱分')}</th>
                <th className="font-normal pl-1 py-1">
                  {t('box-fill-col-gained', 'いまの{{count}}箱で', { count: plannedTargetBoxes })}
                </th>
              </tr>
            </thead>
            <tbody>
              {boxFill.rows.map(row => (
                <tr key={row.atlasId} className="text-right" style={{ borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
                  <td className="text-left pr-2 py-1"><BoxFillItemCell atlasId={row.atlasId} boxFillItems={boxFillItems} /></td>
                  <td className="px-1 py-1"><BoxFillBoxesCell boxesToFill={row.boxesToFill} name={boxFillName(row.atlasId)} targetBoxes={targetBoxes} onSelectBoxes={onSelectBoxes} /></td>
                  <td className="px-1 py-1 tabular-nums">{fmtCount(row.deficit)}</td>
                  <td className="px-1 py-1 tabular-nums">{row.perBox === null ? '—' : fmtCount(row.perBox)}</td>
                  <td className="pl-1 py-1 tabular-nums"><BoxFillGainedCell gained={row.gained} filled={row.filled} /></td>
                </tr>
              ))}
              {boxFill.ticketGroups.map(group => (
                <BoxFillTicketGroupRows
                  key={group.ticketId}
                  group={group}
                  ticketLabel={ticketLabel}
                  boxFillItems={boxFillItems}
                  targetBoxes={targetBoxes}
                  onSelectBoxes={onSelectBoxes}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {boxFill.notInBoxCount > 0 && (
        <p className="text-xs" style={{ color: 'var(--text3)' }}>
          {t('box-fill-not-in-box', '箱から出ない不足: {{count}}種（フリクエで集める）', { count: boxFill.notInBoxCount })}
        </p>
      )}
    </div>
  )
}

const TargetBoxesCard: React.FC<{
  unlimitedBoxes: boolean
  maxBoxes: number
  targetBoxes: number
  onChange: (value: number) => void
}> = ({ unlimitedBoxes, maxBoxes, targetBoxes, onChange }) => {
  const { t } = useTranslation('events')
  return (
    <div className="rounded-lg p-4 flex flex-col gap-3" style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}>
      <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>{t('目標箱数')}</p>
      <div className="flex items-center gap-2">
        <Input
          type="number"
          min={0}
          {...(unlimitedBoxes ? {} : { max: maxBoxes })}
          value={targetBoxes}
          onChange={e => {
            const raw = Number(e.target.value)
            const value = unlimitedBoxes ? Math.max(0, Math.floor(raw)) : Math.min(maxBoxes, Math.max(0, raw))
            onChange(value)
          }}
          className="w-24 text-sm"
        />
        <span className="text-sm" style={{ color: 'var(--text3)' }}>
          {unlimitedBoxes ? t('箱') : `/ ${maxBoxes} ${t('箱')}`}
        </span>
      </div>
    </div>
  )
}

function resolveExtraItemDemand(
  inputMode: InputMode,
  rosterImpact: RosterImpactResult | null,
  reverseResult: ReturnType<typeof reverseCalcBoxes> | null,
): Map<number, number> {
  if (inputMode === 'roster' && rosterImpact) return rosterImpact.solverDemand
  if (inputMode === 'items' && reverseResult) return reverseResult.residualDemand
  return new Map<number, number>()
}

function resolveDropSource(
  usingManualDrops: boolean,
  solverDropSource: EventSolverResult['dropSource'] | undefined,
  hasAtlasDrops: boolean,
): 'manual' | 'atlas' | 'none' {
  if (usingManualDrops) return 'manual'
  if (solverDropSource) return solverDropSource
  return hasAtlasDrops ? 'atlas' : 'none'
}

export const EventPlannerClient: React.FC<Props> = ({ event, items, shopApPrices }) => {
  const { t } = useTranslation('events')
  const { roster: rosterNeed, purpose, effective } = useEffectiveShortfall(items)
  const hasRoster = rosterNeed.status !== 'empty' && rosterNeed.status !== 'unread'
  const materialsLoading = rosterNeed.status === 'loading'
  const maxBoxes = event.lotteries.length
  const { plan, edit } = useBoxPlan(event.id, maxBoxes, event.unlimitedBoxes)
  const inputMode = effectiveMode(plan.mode, hasRoster)
  const setInputMode = (mode: InputMode) => edit(() => ({ mode }))
  const { targetBoxes, ownedCurrency, openedBoxes, manualDropPerRun, itemDemandInput, bonus } = plan

  const selectableItems = useMemo(() => collectSelectableItems(event), [event])
  const itemDemand = useMemo<Map<number, number>>(() => {
    const m = new Map<number, number>()
    const selectable = new Set(selectableItems.map(i => i.id))
    for (const [idStr, qtyStr] of Object.entries(itemDemandInput)) {
      const qty = Number(qtyStr)
      if (qty > 0 && selectable.has(Number(idStr))) m.set(Number(idStr), qty)
    }
    return m
  }, [itemDemandInput, selectableItems])

  const hasAtlasDrops = event.farmingNodes.some(n => n.drops.length > 0)
  const usingManualDrops = !hasAtlasDrops && Number(manualDropPerRun) > 0 && !!event.farmingNodes[0]

  const manualEvent = useMemo<EventPlannerEvent>(() => {
    const manualNum = Number(manualDropPerRun)
    if (hasAtlasDrops || !manualNum || !event.farmingNodes[0]) return event
    return {
      ...event,
      farmingNodes: event.farmingNodes.map((node, i) =>
        i === 0 ? { ...node, drops: [{ itemId: event.currency.id, perRun: manualNum }] } : node,
      ),
    }
  }, [event, hasAtlasDrops, manualDropPerRun])

  const bonused = useMemo(
    () => (hasAtlasDrops ? applyDropBonus(manualEvent, new Map(bonus)) : { event: manualEvent, unapplied: [] }),
    [hasAtlasDrops, manualEvent, bonus],
  )
  const effectiveEvent = bonused.event
  const bonusApplied = hasAtlasDrops && [...bonus.values()].some(n => n > 0)

  const reverseResult = useMemo(() => {
    if (inputMode !== 'items' || itemDemand.size === 0) return null
    return reverseCalcBoxes(effectiveEvent, itemDemand, ownedCurrency, openedBoxes)
  }, [inputMode, itemDemand, effectiveEvent, ownedCurrency, openedBoxes])

  const effectiveBoxes = inputMode === 'items' && reverseResult ? reverseResult.minBoxes : targetBoxes
  const boxLayer = useMemo<BoxLayerResult>(
    () => calcBoxLayer(effectiveEvent, effectiveBoxes, ownedCurrency, openedBoxes),
    [effectiveEvent, effectiveBoxes, ownedCurrency, openedBoxes],
  )
  const shortfallSize = useMemo(
    () => (inputMode === 'roster' && effective ? computeShortfall(effective).size : 0),
    [inputMode, effective],
  )
  const rosterImpact = useMemo<RosterImpactResult | null>(() => {
    if (inputMode !== 'roster' || shortfallSize === 0 || !effective) return null
    return computeRosterImpact(effective, boxLayer, effectiveEvent)
  }, [inputMode, shortfallSize, effective, boxLayer, effectiveEvent])

  const boxFill = useMemo<BoxFillResult | null>(
    () => (rosterImpact ? computeBoxFillRows(effectiveEvent, rosterImpact.shortfall, openedBoxes, boxLayer) : null),
    [rosterImpact, effectiveEvent, openedBoxes, boxLayer],
  )
  const boxFillItems = useMemo(() => {
    const map = new Map<number, { name: string; icon?: string }>()
    for (const box of event.lotteries) {
      const options = (box.selectItems ?? []).flatMap(s => s.options)
      for (const c of [...box.contents, ...box.rareRewards, ...options]) {
        if (!map.has(c.itemId)) map.set(c.itemId, { name: c.name, icon: c.icon })
      }
    }
    return map
  }, [event])

  const solverResult = useMemo<EventSolverResult | null>(() => {
    const totalCurrency = Math.max(0, boxLayer.remainingCurrency)
    const extraItemDemand = resolveExtraItemDemand(inputMode, rosterImpact, reverseResult)
    if (totalCurrency === 0 && extraItemDemand.size === 0 && effectiveEvent.farmingNodes.length === 0) return null
    try {
      return runEventSolver(effectiveEvent, totalCurrency, extraItemDemand)
    } catch {
      return null
    }
  }, [effectiveEvent, boxLayer.remainingCurrency, inputMode, rosterImpact, reverseResult])

  const { maxAp, goldenFruitOwned } = useApBudgetProfile()
  const totalAp = solverResult?.result.total_ap ?? 0
  const apBudget = useMemo(
    () => computeApBudget(totalAp, maxAp, goldenFruitOwned, computeFruitAp(boxLayer.confirmedMaterials, maxAp)),
    [totalAp, maxAp, goldenFruitOwned, boxLayer.confirmedMaterials],
  )

  const lapBox = useMemo(
    () => lastPlannedBox(effectiveEvent, boxLayer.targetBoxes),
    [effectiveEvent, boxLayer.targetBoxes],
  )
  const lapPatterns = useMemo(() => {
    const demand = rosterImpact?.shortfall ?? (inputMode === 'items' ? itemDemand : new Map<number, number>())
    const supplied = allocateSelectItems(effectiveEvent, demand, lapBox?.layer.confirmedMaterials ?? new Map())
    return lapPatternsByQuest(effectiveEvent, supplied, lapBox?.layer.totalCurrencyNeeded ?? 0)
  }, [effectiveEvent, inputMode, rosterImpact, itemDemand, lapBox])

  const dropSource = resolveDropSource(usingManualDrops, solverResult?.dropSource, hasAtlasDrops)

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-1 flex flex-col gap-4">
        <ModeSelectorCard
          hasRoster={hasRoster}
          inputMode={inputMode}
          setInputMode={setInputMode}
          purpose={purpose}
          materialsLoading={materialsLoading}
          rosterError={rosterNeed.status === 'error'}
        />

        {inputMode !== 'items' && (
          <TargetBoxesCard
            unlimitedBoxes={Boolean(event.unlimitedBoxes)}
            maxBoxes={maxBoxes}
            targetBoxes={targetBoxes}
            onChange={(value) => edit(() => ({ targetBoxes: value }))}
          />
        )}

        {inputMode === 'items' && (
          <ItemDemandCard
            selectableItems={selectableItems}
            itemDemandInput={itemDemandInput}
            edit={edit}
            hasReverseResult={Boolean(reverseResult)}
            boxesToOpen={boxLayer.boxesToOpen}
          />
        )}

        <CurrencyAndOpenedCard
          currency={event.currency}
          ownedCurrency={ownedCurrency}
          openedBoxes={openedBoxes}
          edit={edit}
        />

        {hasAtlasDrops && (
          <DropBonusInputs
            targets={[{ itemId: event.currency.id, label: event.currency.name, icon: event.currency.icon }]}
            bonus={bonus}
            unappliedLabels={bonused.unapplied.length > 0 ? [event.currency.name] : []}
            description={t('event-planner-bonus-description', '編成した礼装の 1ドロップにつき +N を入れると、周回数と AP がボーナス込みになります')}
            onChange={(itemId, value) =>
              edit(cur => ({ bonus: { ...(isRecord(cur.bonus) ? cur.bonus : {}), [itemId]: value } }))
            }
          />
        )}

        <ApBudgetInputs />
        {!hasAtlasDrops && <ManualDropCard event={event} manualDropPerRun={manualDropPerRun} edit={edit} />}
      </div>

      <div className="lg:col-span-2 flex flex-col gap-4">
        {inputMode === 'roster' && boxFill && (
          <BoxFillTableCard
            boxFill={boxFill}
            boxFillItems={boxFillItems}
            targetBoxes={targetBoxes}
            plannedTargetBoxes={boxLayer.targetBoxes}
            onSelectBoxes={(boxes) => edit(() => ({ targetBoxes: boxes }))}
          />
        )}

        <EventPlanResultCard
          event={effectiveEvent}
          boxLayer={boxLayer}
          solverResult={solverResult}
          apBudget={apBudget}
          dropSource={dropSource}
        />
        <BoxLapEfficiency
          patterns={lapPatterns}
          boxBasis={lapBox}
          event={effectiveEvent}
          shopApPrices={shopApPrices}
        />
        {bonusApplied && (
          <p className="text-xs" style={{ color: 'var(--text3)' }}>
            {t('event-planner-bonus-applied', '入れたドロップ増加礼装のボーナス（1ドロップにつき +N）を足して計算しています。')}
          </p>
        )}
      </div>
    </div>
  )
}
