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
  weightedFarmingPerRun,
  addBoxSupplyPerRun,
  farmedCurrencyShare,
  type LapSupply,
  type BoxLayerResult,
  type RosterImpactResult,
  type BoxFillResult,
  type EventSolverResult,
} from '../../lib/event-plan'
import { shopSupplyFromFarming } from '../../lib/event-shop-summary'
import { isServantOnlyShop } from '../../lib/event-features'
import { useEffectiveShortfall } from '../../hooks/use-effective-shortfall'
import { useShopLapInputs } from './use-shop-lap-inputs'
import { EventPlanResultCard } from './EventPlanResultCard'
import { EventLapEfficiency } from './EventLapEfficiency'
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

export const EventPlannerClient: React.FC<Props> = ({ event, items, shopApPrices }) => {
  const { t } = useTranslation('events')

  // ── Roster (read-only) ───────────────────────────────────────────────────────
  // 育成計画（サーヴァントとクラススコア）・実所持数・周回目的から求めた実効不足。
  const { roster: rosterNeed, purpose, effective } = useEffectiveShortfall(items)

  // 育成計画を読む前（unread）は未設定と同じに扱い、ボタン・説明・入力モードの初期値を変えない。
  const hasRoster = rosterNeed.status !== 'empty' && rosterNeed.status !== 'unread'
  const materialsLoading = rosterNeed.status === 'loading'

  // ── Saved inputs (device-local, per event) ─────────────────────────────────
  const maxBoxes = event.lotteries.length
  const { plan, edit } = useBoxPlan(event.id, maxBoxes, event.unlimitedBoxes)

  // ── Mode ────────────────────────────────────────────────────────────────────
  // 選んだ入力モードが保存されるまでは、育成計画の有無から描画のたびに決める（読み込み完了で roster に変わる）。
  // 保存値が roster でも育成計画が無ければ、保存値は残したまま箱数で表示する。
  const inputMode = effectiveMode(plan.mode, hasRoster)
  const setInputMode = (mode: InputMode) => edit(() => ({ mode }))

  // ── Inputs ──────────────────────────────────────────────────────────────────
  const { targetBoxes, ownedCurrency, openedBoxes, manualDropPerRun, itemDemandInput, bonus } = plan

  const selectableItems = useMemo(() => collectSelectableItems(event), [event])

  // Parsed item demand Map (atlasId → qty), positive entries only
  const itemDemand = useMemo<Map<number, number>>(() => {
    const m = new Map<number, number>()
    // 取り込み直しで箱の中身から消えた素材の保存値は、欄に出ないので需要にも数えない。
    const selectable = new Set(selectableItems.map(i => i.id))
    for (const [idStr, qtyStr] of Object.entries(itemDemandInput)) {
      const qty = Number(qtyStr)
      if (qty > 0 && selectable.has(Number(idStr))) m.set(Number(idStr), qty)
    }
    return m
  }, [itemDemandInput, selectableItems])

  // ── Derived: effective drop override ─────────────────────────────────────────
  const hasAtlasDrops = event.farmingNodes.some(n => n.drops.length > 0)
  const usingManualDrops = !hasAtlasDrops && Number(manualDropPerRun) > 0 && !!event.farmingNodes[0]

  // Build event with manual drops substituted when Atlas data is absent and user typed one
  const manualEvent = useMemo<EventPlannerEvent>(() => {
    const manualNum = Number(manualDropPerRun)
    if (hasAtlasDrops || !manualNum || !event.farmingNodes[0]) return event

    // Inject the manual drop into the first farming node as currency drop
    return {
      ...event,
      farmingNodes: event.farmingNodes.map((node, i) =>
        i === 0
          ? {
              ...node,
              drops: [{ itemId: event.currency.id, perRun: manualNum }],
            }
          : node
      ),
    }
  }, [event, hasAtlasDrops, manualDropPerRun])

  // ボーナスは箱を開ける通貨だけが対象。手入力のドロップには足さない（礼装の分も含めて入れてもらう）。
  const bonused = useMemo(
    () => (hasAtlasDrops ? applyDropBonus(manualEvent, new Map(bonus)) : { event: manualEvent, unapplied: [] }),
    [hasAtlasDrops, manualEvent, bonus],
  )
  const effectiveEvent = bonused.event
  const bonusApplied = hasAtlasDrops && [...bonus.values()].some(n => n > 0)

  // ── Calculations ────────────────────────────────────────────────────────────

  // 直接指定モード(US-2): 欲しいアイテム数 → 最小箱数を逆算。
  const reverseResult = useMemo(() => {
    if (inputMode !== 'items' || itemDemand.size === 0) return null
    return reverseCalcBoxes(effectiveEvent, itemDemand, ownedCurrency, openedBoxes)
  }, [inputMode, itemDemand, effectiveEvent, ownedCurrency, openedBoxes])

  // 実効箱数: items モードでは逆算結果、それ以外はスライダー値。
  const effectiveBoxes = inputMode === 'items' && reverseResult
    ? reverseResult.minBoxes
    : targetBoxes

  const boxLayer = useMemo<BoxLayerResult>(() => {
    return calcBoxLayer(effectiveEvent, effectiveBoxes, ownedCurrency, openedBoxes)
  }, [effectiveEvent, effectiveBoxes, ownedCurrency, openedBoxes])

  // 不足素材(育成ロスター)。roster モードでのみ算出。
  const shortfallSize = useMemo(
    () => (inputMode === 'roster' && effective ? computeShortfall(effective).size : 0),
    [inputMode, effective],
  )

  // 育成インパクト: 箱の確定報酬で不足をどれだけ充当するか。交換所の品目は充当に使わない。
  const rosterImpact = useMemo<RosterImpactResult | null>(() => {
    if (inputMode !== 'roster' || shortfallSize === 0 || !effective) return null
    return computeRosterImpact(effective, boxLayer, effectiveEvent)
  }, [inputMode, shortfallSize, effective, boxLayer, effectiveEvent])

  // 不足素材ごとの、箱で埋まるまでの箱数。素材名は箱の中身から引く。
  const boxFill = useMemo<BoxFillResult | null>(() => {
    if (!rosterImpact) return null
    return computeBoxFillRows(effectiveEvent, rosterImpact.shortfall, openedBoxes, boxLayer)
  }, [rosterImpact, effectiveEvent, openedBoxes, boxLayer])
  const boxFillItems = useMemo(() => {
    const map = new Map<number, { name: string; icon?: string }>()
    for (const box of event.lotteries) {
      const options = (box.selectItems ?? []).flatMap(s => s.options)
      for (const c of [...box.contents, ...box.rareRewards, ...options]) if (!map.has(c.itemId)) map.set(c.itemId, { name: c.name, icon: c.icon })
    }
    return map
  }, [event])

  // 表の1行と交換券のまとめで同じ形のセルを使う。
  const boxFillName = (atlasId: number) => boxFillItems.get(atlasId)?.name || `#${atlasId}`
  const itemCell = (atlasId: number) => {
    const icon = boxFillItems.get(atlasId)?.icon
    return (
      <div className="flex items-center gap-1 min-w-0">
        {icon && (
          <img src={icon} alt="" className="w-5 h-5 object-contain flex-shrink-0" onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
        )}
        <span className="truncate max-w-[6.5rem] sm:max-w-none">{boxFillName(atlasId)}</span>
      </div>
    )
  }
  const boxesCell = (boxesToFill: number | null, name: string) =>
    boxesToFill === null ? (
      <span style={{ color: 'var(--text3)' }}>{t('box-fill-unreachable', '箱だけでは埋まらない')}</span>
    ) : (
      <Button
        size="sm"
        variant={targetBoxes === boxesToFill ? 'default' : 'outline'}
        className="h-7 px-2 text-xs tabular-nums"
        aria-pressed={targetBoxes === boxesToFill}
        aria-label={t('box-fill-select', '{{name}}の不足を埋める{{count}}箱を目標箱数にする', { name, count: boxesToFill })}
        onClick={() => edit(() => ({ targetBoxes: boxesToFill }))}
      >
        {t('box-fill-boxes', '{{count}}箱', { count: boxesToFill })}
      </Button>
    )
  const gainedCell = (gained: number, filled: boolean) => (
    <>
      {fmtCount(gained)}
      {filled && (
        <span className="block whitespace-nowrap font-semibold" style={{ color: 'var(--gold)' }}>
          ✓ {t('box-fill-filled', '解消')}
        </span>
      )}
    </>
  )

  const solverResult = useMemo<EventSolverResult | null>(() => {
    // 箱を開ける通貨だけを集める。交換所の対価は足さない。
    const totalCurrency = Math.max(0, boxLayer.remainingCurrency)

    // roster モードの残余不足を直接ドロップ需要としてソルバーに渡す。
    const extraItemDemand =
      inputMode === 'roster' && rosterImpact
        ? rosterImpact.solverDemand
        : inputMode === 'items' && reverseResult
        ? reverseResult.residualDemand
        : new Map<number, number>()

    if (totalCurrency === 0 && extraItemDemand.size === 0 && effectiveEvent.farmingNodes.length === 0) {
      return null
    }

    try {
      return runEventSolver(effectiveEvent, totalCurrency, extraItemDemand)
    } catch {
      return null
    }
  }, [effectiveEvent, boxLayer.remainingCurrency, inputMode, rosterImpact, reverseResult])

  // ── AP予算（マスターレベル → 最大AP → 黄金の果実 → 聖晶石 → 課金額）───────────
  const { maxAp, goldenFruitOwned } = useApBudgetProfile()
  const totalAp = solverResult?.result.total_ap ?? 0
  const apBudget = useMemo(
    () => computeApBudget(totalAp, maxAp, goldenFruitOwned, computeFruitAp(boxLayer.confirmedMaterials, maxAp)),
    [totalAp, maxAp, goldenFruitOwned, boxLayer.confirmedMaterials],
  )

  // 周回の効率: AP予算と同じ周回計画（周回先・周回数）の1周あたりに、箱の中身（交換券の割り当て後）と交換所で買える分を周回数で割って足す。
  const shopInputs = useShopLapInputs(event)
  const lapSupply = useMemo<LapSupply | null>(() => {
    const result = solverResult?.result
    const base = result ? weightedFarmingPerRun(effectiveEvent, result.quests) : null
    if (!result || !base) return null
    // rosterImpact は roster モードでしか求めない。箱数指定モードには割り当てる不足が無い。
    const demand = rosterImpact?.shortfall ?? (inputMode === 'items' ? itemDemand : new Map<number, number>())
    const supplied = allocateSelectItems(effectiveEvent, demand, boxLayer.confirmedMaterials)
    const withBox = addBoxSupplyPerRun(base.perRun, supplied, result.total_lap, farmedCurrencyShare(boxLayer))
    // shortcut: 交換所タブのドロップ増加礼装のボーナスは入れず、箱計画の effectiveEvent の値で数える。ずれが気になったら交換所の effectiveBonus を渡す
    const { shop } = effectiveEvent
    // 箱の通貨は箱に使うので、交換所の対価が箱の通貨でも周回で貯まる分に数えない。
    const costIds = shop.map(i => i.costItemId).filter(id => id !== effectiveEvent.currency.id)
    const earned = new Map(costIds.map(id => [id, (base.perRun.get(id) ?? 0) * result.total_lap]))
    const { counts, owned, remaining } = shopInputs
    const bought = shopSupplyFromFarming(shop, counts, owned, earned, shopApPrices ?? {}, remaining)
    // 手持ちで払う分は除いてあるので、割合は 1。
    return { ap: base.ap, perRun: addBoxSupplyPerRun(withBox, bought, result.total_lap, 1) }
  }, [solverResult, effectiveEvent, inputMode, rosterImpact, itemDemand, boxLayer, shopInputs, shopApPrices])

  return (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Input panel */}
            <div className="lg:col-span-1 flex flex-col gap-4">
              {/* Mode selector */}
              <div
                className="rounded-lg p-4 flex flex-col gap-3"
                style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
              >
                <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
                  {t('入力モード')}
                </p>
                <div className="flex gap-2 flex-wrap">
                  {hasRoster && (
                    <Button
                      size="sm"
                      variant={inputMode === 'roster' ? 'default' : 'outline'}
                      className="text-xs"
                      onClick={() => setInputMode('roster')}
                    >
                      {t('育成ロスター')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={inputMode === 'boxes' ? 'default' : 'outline'}
                    className="text-xs"
                    onClick={() => setInputMode('boxes')}
                  >
                    {t('箱数指定')}
                  </Button>
                  <Button
                    size="sm"
                    variant={inputMode === 'items' ? 'default' : 'outline'}
                    className="text-xs"
                    onClick={() => setInputMode('items')}
                  >
                    {t('欲しい素材指定')}
                  </Button>
                </div>
                {!hasRoster && (
                  <p className="text-xs" style={{ color: 'var(--text3)' }}>
                    {t('ロスター未設定時の説明')}
                  </p>
                )}
                {inputMode === 'roster' && <EventPurposeIndicator purpose={purpose} />}
                {inputMode === 'roster' && materialsLoading && (
                  <p className="text-xs" style={{ color: 'var(--text3)' }}>
                    {t('素材データ読み込み中')}
                  </p>
                )}
                {inputMode === 'roster' && rosterNeed.status === 'error' && (
                  <p className="text-xs" style={{ color: 'var(--red)' }}>
                    {t('event-roster-material-error', '育成素材データの一部を取得できませんでした。時間をおいて再読み込みしてください。')}
                  </p>
                )}
              </div>

              {/* Target boxes (boxes/roster modes — items mode derives the box count) */}
              {inputMode !== 'items' && (
                <div
                  className="rounded-lg p-4 flex flex-col gap-3"
                  style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
                >
                  <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
                    {t('目標箱数')}
                  </p>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      {...(event.unlimitedBoxes ? {} : { max: maxBoxes })}
                      value={targetBoxes}
                      onChange={e => {
                        const value = event.unlimitedBoxes
                          ? Math.max(0, Math.floor(Number(e.target.value)))
                          : Math.min(maxBoxes, Math.max(0, Number(e.target.value)))
                        edit(() => ({ targetBoxes: value }))
                      }}
                      className="w-24 text-sm"
                    />
                    <span className="text-sm" style={{ color: 'var(--text3)' }}>
                      {event.unlimitedBoxes ? t('箱') : `/ ${maxBoxes} ${t('箱')}`}
                    </span>
                  </div>
                </div>
              )}

              {/* Direct item demand (items mode — US-2) */}
              {inputMode === 'items' && (
                <div
                  className="rounded-lg p-4 flex flex-col gap-3"
                  style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
                >
                  <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
                    {t('欲しい素材の個数')}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--text3)' }}>
                    {t('欲しい素材説明')}
                  </p>
                  <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
                    {selectableItems.map(({ id, name, icon }) => (
                      <div key={id} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 min-w-0">
                          {icon && (
                            <img src={icon} alt={name} className="w-5 h-5 object-contain flex-shrink-0" onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                          )}
                          <span className="text-xs truncate" style={{ color: 'var(--text2)' }}>
                            {name || `#${id}`}
                          </span>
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
                  {reverseResult && (
                    <p className="text-xs" style={{ color: 'var(--text3)' }}>
                      {t('逆算結果説明', { boxes: boxLayer.boxesToOpen })}
                    </p>
                  )}
                </div>
              )}

              {/* Owned currency */}
              <div
                className="rounded-lg p-4 flex flex-col gap-3"
                style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
              >
                <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
                  {t('所持通貨')}
                </p>
                <div className="flex items-center gap-2">
                  {event.currency.icon && (
                    <img
                      src={event.currency.icon}
                      alt={event.currency.name}
                      className="w-6 h-6"
                      onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
                    />
                  )}
                  <Input
                    type="number"
                    min={0}
                    value={ownedCurrency}
                    onChange={e => edit(() => ({ ownedCurrency: Math.max(0, Number(e.target.value)) }))}
                    className="w-28 text-sm"
                    placeholder="0"
                  />
                  <span className="text-xs" style={{ color: 'var(--text3)' }}>
                    {event.currency.name}
                  </span>
                </div>
                <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
                  {t('今開けた箱数')}
                </p>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    value={openedBoxes}
                    onChange={e => edit(() => ({ openedBoxes: Math.max(0, Math.floor(Number(e.target.value))) }))}
                    className="w-28 text-sm"
                    placeholder="0"
                  />
                  <span className="text-xs" style={{ color: 'var(--text3)' }}>
                    {t('箱')}
                  </span>
                </div>
              </div>

              {/* ドロップ増加礼装のボーナス（ドロップの統計があるときだけ） */}
              {hasAtlasDrops && (
                <DropBonusInputs
                  targets={[{ itemId: event.currency.id, label: event.currency.name, icon: event.currency.icon }]}
                  bonus={bonus}
                  unappliedLabels={bonused.unapplied.length > 0 ? [event.currency.name] : []}
                  description={t(
                    'event-planner-bonus-description',
                    '編成した礼装の 1ドロップにつき +N を入れると、周回数と AP がボーナス込みになります',
                  )}
                  onChange={(itemId, value) =>
                    edit(cur => ({ bonus: { ...(isRecord(cur.bonus) ? cur.bonus : {}), [itemId]: value } }))
                  }
                />
              )}

              {/* Master profile: AP予算（マスターレベル + 所持黄金の果実） */}
              <ApBudgetInputs />

              {/* Manual drop fallback (US-5) */}
              {!hasAtlasDrops && (
                <div
                  className="rounded-lg p-4 flex flex-col gap-3"
                  style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
                >
                  <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
                    {t('手入力ドロップ')}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--text3)' }}>
                    {t('手入力ドロップ説明')}
                  </p>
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
              )}
            </div>

            {/* Result panel */}
            <div className="lg:col-span-2 flex flex-col gap-4">

              {/* 箱で埋まる不足素材 (mode=roster only) */}
              {inputMode === 'roster' && boxFill && (
                <div
                  className="rounded-lg p-4 flex flex-col gap-3"
                  style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
                >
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
                              {t('box-fill-col-gained', 'いまの{{count}}箱で', { count: boxLayer.targetBoxes })}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {boxFill.rows.map(row => {
                            const name = boxFillName(row.atlasId)
                            return (
                              <tr key={row.atlasId} className="text-right" style={{ borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
                                <td className="text-left pr-2 py-1">{itemCell(row.atlasId)}</td>
                                <td className="px-1 py-1">{boxesCell(row.boxesToFill, name)}</td>
                                <td className="px-1 py-1 tabular-nums">{fmtCount(row.deficit)}</td>
                                <td className="px-1 py-1 tabular-nums">{row.perBox === null ? '—' : fmtCount(row.perBox)}</td>
                                <td className="pl-1 py-1 tabular-nums">{gainedCell(row.gained, row.filled)}</td>
                              </tr>
                            )
                          })}
                          {boxFill.ticketGroups.map(group => {
                            const label = t('box-fill-ticket-group', '交換券で選べる素材')
                            return (
                              <React.Fragment key={group.ticketId}>
                                <tr className="text-right" style={{ borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
                                  <td className="text-left pr-2 py-1 font-semibold">
                                    <div className="max-w-[6.5rem] sm:max-w-none">{label}</div>
                                  </td>
                                  <td className="px-1 py-1">{boxesCell(group.boxesToFill, label)}</td>
                                  <td className="px-1 py-1 tabular-nums">{fmtCount(group.totalDeficit)}</td>
                                  <td className="px-1 py-1 tabular-nums">{group.perBox === null ? '—' : fmtCount(group.perBox)}</td>
                                  <td className="pl-1 py-1 tabular-nums">{gainedCell(group.gained, group.filled)}</td>
                                </tr>
                                {group.items.map(item => (
                                  <tr key={item.atlasId} className="text-right" style={{ color: 'var(--text2)' }}>
                                    <td className="text-left pl-2 pr-1 py-1">{itemCell(item.atlasId)}</td>
                                    <td />
                                    <td className="px-1 py-1 tabular-nums">{fmtCount(item.deficit)}</td>
                                    <td colSpan={2} />
                                  </tr>
                                ))}
                              </React.Fragment>
                            )
                          })}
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
              )}

              {/* Main result card */}
              <EventPlanResultCard
                event={effectiveEvent}
                boxLayer={boxLayer}
                solverResult={solverResult}
                apBudget={apBudget}
                dropSource={
                  usingManualDrops
                    ? 'manual'
                    : solverResult?.dropSource ?? (hasAtlasDrops ? 'atlas' : 'none')
                }
              />
              <EventLapEfficiency supply={lapSupply} withShop={event.shop.length > 0 && !isServantOnlyShop(event.shop)} />
              {bonusApplied && (
                <p className="text-xs" style={{ color: 'var(--text3)' }}>
                  {t(
                    'event-planner-bonus-applied',
                    '入れたドロップ増加礼装のボーナス（1ドロップにつき +N）を足して計算しています。',
                  )}
                </p>
              )}
            </div>
          </div>
  )
}
