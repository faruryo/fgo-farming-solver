'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { useDrops } from '../../hooks/use-drops'
import { Drops } from '../../lib/get-drops'
import { Item } from '../../interfaces/atlas-academy'
import {
  priceCandidates,
  allocateAndMeasure,
  CandidateRef,
  DenominatorMode,
} from '../../lib/material-selection-advisor'
import {
  buildNeedByApiItemId,
  buffer,
  computeFiniteTarget,
} from '../../lib/quest-efficiency'
import { toStockItemLike } from '../../lib/farming/build-solve-params'
import { useStockTarget } from '../../hooks/use-stock-target'
import { ServantPraise } from '../farming/ServantPraise'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Link } from '../common/link'
import { latestCraftEventId } from '../../lib/event-features'
import {
  advisorUnit,
  buildAdvisorAdvice,
  formatAdvisorNumber,
  type AdvisorRow,
} from './selection-advisor/advice'
import { CandidateRowCard } from './selection-advisor/candidate-row'
import { CandidatePicker, type AddableItem } from './selection-advisor/candidate-picker'
import { AdvisorToolbar, AdvisorTotalField } from './selection-advisor/mode-toolbar'
import { ExchangeTicketAdvisor } from './exchange-ticket/exchange-ticket-advisor'
import { CollapsibleSection } from '../common/collapsible-section'
import type { ExchangeTicket } from '../../lib/exchange-tickets'

export type MaterialSelectionAdvisorProps = {
  /** 全選択可能アイテム(Atlas Academy)。 */
  items: Item[]
  /** atlasId 文字列 -> 必要数(育成計算機の material/result)。 */
  amounts: Record<string, number>
  /** atlasId 文字列 -> 所持数(育成計算機の posession)。 */
  possession: Record<string, number | undefined>
  /** 今使える交換券（期限の近い順）。 */
  tickets?: ExchangeTicket[]
  /** 所持数の更新。undefined は未入力に戻す。 */
  onPossessionChange: (id: string, value: number | undefined) => void
}

type AdvisorConfig = {
  /** 候補素材の atlasId 文字列リスト。 */
  candidateIds: string[]
  /** 獲得可能総数。 */
  total: number
  /** 最適化モード。 */
  mode: DenominatorMode
}

const STORAGE_KEY = STORAGE_KEYS.MATERIAL_SELECTION_ADVISOR
const DEFAULT_CONFIG: AdvisorConfig = { candidateIds: [], total: 0, mode: 'ap' }
const CRAFT_EVENT_ID = latestCraftEventId()

function rankAddableItem(item: AddableItem): number {
  if (item.deficiency > 0) return 0
  if (item.required > 0) return 1
  return 2
}

export const MaterialSelectionAdvisor = ({
  items = [],
  amounts,
  possession,
  tickets = [],
  onPossessionChange,
}: MaterialSelectionAdvisorProps) => {
  const { t } = useTranslation('material')
  const [config, setConfig] = useLocalStorage<AdvisorConfig>(STORAGE_KEY, DEFAULT_CONFIG)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const {
    purpose,
    stockEnabled,
    stockBuffer: resolvedStockBuffer,
  } = useStockTarget()
  const finitePurpose = purpose === 'reserve' ? 'reserve' : 'training'

  const drops = useDrops()

  const itemsById = useMemo(() => {
    const m = new Map<string, Item>()
    for (const it of items) m.set(it.id.toString(), it)
    return m
  }, [items])

  const dropItemByAtlasId = useMemo(() => {
    const m = new Map<string, Drops['items'][number]>()
    for (const it of drops.items) {
      if (it.atlasId != null) m.set(String(it.atlasId), it)
    }
    return m
  }, [drops.items])

  const deficiencyFor = useCallback(
    (id: string): number => {
      const required = Number(Reflect.get(amounts, id) ?? 0)
      const owned = Number(Reflect.get(possession, id) ?? 0)
      const itemLike = itemsById.get(id) ?? dropItemByAtlasId.get(id)
      return itemLike
        ? Math.max(
            0,
            computeFiniteTarget(toStockItemLike(itemLike), required, resolvedStockBuffer, finitePurpose) - owned,
          )
        : Math.max(0, required - owned)
    },
    [amounts, possession, itemsById, dropItemByAtlasId, resolvedStockBuffer, finitePurpose],
  )

  const bufferFor = useCallback(
    (id: string): number => {
      if (!stockEnabled) return 0
      const itemLike = itemsById.get(id) ?? dropItemByAtlasId.get(id)
      return itemLike ? buffer(toStockItemLike(itemLike), resolvedStockBuffer) : 0
    },
    [itemsById, dropItemByAtlasId, resolvedStockBuffer, stockEnabled],
  )

  const questIds = useMemo(() => drops.quests.map((q) => q.id), [drops.quests])
  const fullNeed = useMemo(
    () => buildNeedByApiItemId(amounts, possession, drops, resolvedStockBuffer, purpose),
    [amounts, possession, drops, resolvedStockBuffer, purpose],
  )

  const candidateRefs = useMemo<CandidateRef[]>(
    () =>
      config.candidateIds
        .map((id) => {
          const shortId = dropItemByAtlasId.get(id)?.id
          if (shortId == null) return null
          return { id, shortId, deficiency: deficiencyFor(id) }
        })
        .filter((c): c is CandidateRef => c != null),
    [config.candidateIds, dropItemByAtlasId, deficiencyFor],
  )

  const pricing = useMemo(
    () => priceCandidates(drops, fullNeed, candidateRefs, config.mode, questIds),
    [drops, fullNeed, candidateRefs, config.mode, questIds],
  )

  const setMode = useCallback((mode: DenominatorMode) => setConfig((prev) => ({ ...prev, mode })), [setConfig])
  const setTotal = useCallback(
    (total: number) =>
      setConfig((prev) => ({ ...prev, total: Math.max(0, Math.floor(Number.isFinite(total) ? total : 0)) })),
    [setConfig],
  )
  const addCandidate = useCallback(
    (id: string) =>
      setConfig((prev) =>
        prev.candidateIds.includes(id) ? prev : { ...prev, candidateIds: [...prev.candidateIds, id] },
      ),
    [setConfig],
  )
  const removeCandidate = useCallback(
    (id: string) => setConfig((prev) => ({ ...prev, candidateIds: prev.candidateIds.filter((c) => c !== id) })),
    [setConfig],
  )
  const reset = useCallback(() => setConfig(DEFAULT_CONFIG), [setConfig])

  const { rows, totalSaved, totalAllocated, top } = useMemo(() => {
    const result = allocateAndMeasure(drops, fullNeed, candidateRefs, pricing, config.total, config.mode, questIds)
    const nextRows: AdvisorRow[] = candidateRefs.flatMap((c, i) => {
      const alloc = result.allocations.at(i)
      if (!alloc) return []
      const trainingRequired = Number(Reflect.get(amounts, c.id) ?? 0)
      const stockBuffer = bufferFor(c.id)
      const owned = Number(Reflect.get(possession, c.id) ?? 0)
      return [{
        item: itemsById.get(c.id) ?? ({ id: Number(c.id), name: c.id } as Item),
        id: c.id,
        required: purpose === 'reserve' ? Math.max(trainingRequired, stockBuffer) : trainingRequired,
        trainingRequired,
        stockBuffer,
        owned,
        deficiency: c.deficiency,
        allocated: alloc.allocated,
        stillShort: Math.max(0, c.deficiency - alloc.allocated),
        valuePerCopy: alloc.valuePerCopy,
        saved: alloc.saved,
        byproduct: alloc.byproduct,
        noDropData: alloc.noDropData,
      }]
    })
    const bestRow = nextRows
      .filter((r) => r.allocated > 0)
      .reduce<AdvisorRow | null>((best, r) => (best == null || r.saved > best.saved ? r : best), null)
    return { rows: nextRows, totalSaved: result.totalSaved, totalAllocated: result.totalAllocated, top: bestRow }
  }, [drops, fullNeed, candidateRefs, pricing, config.total, config.mode, questIds, amounts, possession, itemsById, bufferFor, purpose])

  const addableItems = useMemo<AddableItem[]>(() => {
    const selected = new Set(config.candidateIds)
    return items
      .filter((it) => !selected.has(it.id.toString()))
      .map((it) => {
        const id = it.id.toString()
        const required = (Reflect.get(amounts, id) as number | undefined) ?? 0
        return { it, id, required, deficiency: deficiencyFor(id) }
      })
      .sort((a, b) => rankAddableItem(a) - rankAddableItem(b) || a.it.priority - b.it.priority)
  }, [items, config.candidateIds, amounts, deficiencyFor])

  const advice = useMemo(
    () =>
      buildAdvisorAdvice({
        candidateCount: config.candidateIds.length,
        total: config.total,
        mode: config.mode,
        totalAllocated,
        totalSaved,
        top,
        rows,
      }),
    [config.candidateIds.length, config.total, config.mode, totalAllocated, totalSaved, top, rows],
  )

  if (!mounted) return null

  const totalField = <AdvisorTotalField total={config.total} onTotalChange={setTotal} />
  const manualAdvisor = (
    <>
      <ServantPraise message={advice} size={44} />

      {rows.length > 0 && (
        <div className="flex flex-col gap-2">
          {rows.map((row) => (
            <CandidateRowCard key={row.id} row={row} mode={config.mode} onRemove={removeCandidate} />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <CandidatePicker addableItems={addableItems} onAdd={addCandidate} />
        {(config.candidateIds.length > 0 || config.total > 0) && (
          <Button type="button" variant="ghost" size="sm" onClick={reset}>
            リセット
          </Button>
        )}
        {totalSaved > 0 && (
          <span className="ml-auto text-sm font-semibold" style={{ color: 'var(--green)' }}>
            合計 −{formatAdvisorNumber(totalSaved)} {advisorUnit(config.mode)} 節約
          </span>
        )}
      </div>
    </>
  )

  return (
    <TooltipProvider>
      <div className="flex flex-col gap-4">
        {CRAFT_EVENT_ID !== undefined && (
          <Link href={`/events/${CRAFT_EVENT_ID}`} className="self-start" style={{ color: 'var(--gold)', fontSize: 12 }}>
            {t('advisor-craft-event-link', '水着2026のクラフトはイベントページへ')}
          </Link>
        )}

        <AdvisorToolbar mode={config.mode} purpose={purpose} onModeChange={setMode}>
          {tickets.length === 0 && totalField}
        </AdvisorToolbar>

        {tickets.length === 0 ? (
          manualAdvisor
        ) : (
          <>
            <ExchangeTicketAdvisor
              tickets={tickets}
              itemsById={itemsById}
              dropItemByAtlasId={dropItemByAtlasId}
              drops={drops}
              questIds={questIds}
              fullNeed={fullNeed}
              deficiencyFor={deficiencyFor}
              possession={possession}
              onPossessionChange={onPossessionChange}
              mode={config.mode}
              purpose={purpose}
            />
            <CollapsibleSection title={t('exchange-ticket-manual-heading', 'そのほかの配布・交換')}>
              <div className="flex flex-col gap-4">
                {totalField}
                {manualAdvisor}
              </div>
            </CollapsibleSection>
          </>
        )}
      </div>
    </TooltipProvider>
  )
}
