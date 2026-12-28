import { useMemo } from 'react'
import { useActiveCampaigns } from '../../hooks/use-active-campaigns'
import { useDashboardMeta } from '../../hooks/use-dashboard-meta'
import { useDashboardResult } from '../../hooks/use-dashboard-result'
import { useDrops } from '../../hooks/use-drops'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { usePodFreeQuests } from '../../hooks/use-pod-free-quests'
import { useRecentResult } from '../../hooks/use-recent-result'
import { estimateEntry } from '../../lib/bond/entry-estimate'
import { bondIncrement, groupByQuest } from '../../lib/bond/estimate'
import { plannedLapsByQuest } from '../../lib/bond/plan'
import { podFreeEndsAtByQuest } from '../../lib/bond/pod-free'
import { bondQuestCandidates } from '../../lib/bond/quest-candidates'
import { allocateTeapotRuns } from '../../lib/bond/teapot'
import {
  defaultBondQuestId,
  emptyBondTrackerState,
  parseBondTrackerState,
  type BondTrackerEntry,
  type BondTrackerState,
} from '../../lib/bond/state'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { MATERIAL_CLASS_NAMES, type MaterialCatalogServant } from '../../lib/material-catalog'

const DEFAULT_TARGET_LEVEL = 15
const INITIAL_STATE = emptyBondTrackerState()

const useBondActions = (
  setState: (update: (prev: BondTrackerState) => BondTrackerState) => void,
) => ({
  addEntry: (entry: BondTrackerEntry) =>
    setState(prev =>
      prev.entries.some(e => e.servantId === entry.servantId) ? prev : { ...prev, entries: [...prev.entries, entry] },
    ),
  updateEntry: (entry: BondTrackerEntry) =>
    setState(prev => ({ ...prev, entries: prev.entries.map(e => (e.servantId === entry.servantId ? entry : e)) })),
  removeEntry: (servantId: number) =>
    setState(prev => ({ ...prev, entries: prev.entries.filter(e => e.servantId !== servantId) })),
  setTeapot: (teapot: Partial<BondTrackerState['teapot']>) =>
    setState(prev => ({ ...prev, teapot: { ...prev.teapot, ...teapot } })),
  setUseApples: (useApples: boolean) => setState(prev => ({ ...prev, useApples })),
})

export const newBondEntry = (servant: MaterialCatalogServant, questId: string): BondTrackerEntry => ({
  servantId: servant.id,
  questId,
  currentLevel: 0,
  remainingToNext: bondIncrement(servant.bondGrowth, 0) ?? 0,
  targetLevel: DEFAULT_TARGET_LEVEL,
  observedPerRun: 0,
  observedTeapotRun: false,
  measuredQuestId: questId,
})

const computeBondEstimates = ({
  entries,
  servantsById,
  candidatesByClass,
  questsById,
  teapotStock,
  podFree,
}: {
  entries: readonly BondTrackerEntry[]
  servantsById: ReadonlyMap<number, MaterialCatalogServant>
  candidatesByClass: ReadonlyMap<string, ReturnType<typeof bondQuestCandidates>>
  questsById: ReadonlyMap<string, Parameters<typeof estimateEntry>[0]['questsById'] extends ReadonlyMap<string, infer Q> ? Q : never>
  teapotStock: number | null
  podFree: NonNullable<Parameters<typeof estimateEntry>[0]['podFree']>
}) => {
  const baseCards = entries.map(entry => {
    const servant = servantsById.get(entry.servantId)
    const candidates = (servant && candidatesByClass.get(servant.className)) || []
    const estimate = estimateEntry({ entry, growth: servant?.bondGrowth, candidates, questsById, teapotStock: null, podFree })
    return { servant, candidates, estimate }
  })
  const questInputs = baseCards.map(({ estimate }) => ({
    questId: estimate.entry.questId,
    area: estimate.candidate?.quest.area ?? '',
    effectiveAp: estimate.candidate?.effectiveAp ?? 0,
    runs: estimate.result?.runs.runsWithoutTeapot ?? null,
  }))
  const summary = groupByQuest(questInputs, podFree, teapotStock)
  if (teapotStock === null) return { cards: baseCards, summary }
  const teapotByQuest = allocateTeapotRuns(
    questInputs.map(({ questId, area, effectiveAp, runs }) => ({ questId, area, effectiveAp, runsWithoutTeapot: runs })),
    teapotStock,
  )
  const cards = baseCards.map(({ servant, candidates, estimate: base }) => ({
    servant,
    candidates,
    estimate: estimateEntry({
      entry: base.entry,
      growth: servant?.bondGrowth,
      candidates,
      questsById,
      teapotStock: teapotByQuest.get(base.entry.questId) ?? 0,
      podFree,
    }),
  }))
  return { cards, summary }
}

export const useBondTracker = (servants: MaterialCatalogServant[] | undefined) => {
  const drops = useDrops()
  const { activeCampaigns, nowSec } = useActiveCampaigns(drops.campaigns)
  const { data: dashboardMeta } = useDashboardMeta()
  const podFreePeriods = dashboardMeta?.podFreePeriods
  const { questIds: podFreeQuestIds } = usePodFreeQuests(podFreePeriods, nowSec)
  const [state, setState] = useLocalStorage<BondTrackerState>(STORAGE_KEYS.BOND_TRACKER, INITIAL_STATE, {
    onGet: parseBondTrackerState,
  })
  const { result: recentResult } = useRecentResult()
  const campaignAdjustedResult = useDashboardResult(recentResult, drops.isLoading ? null : drops)
  const displayResult = campaignAdjustedResult ?? recentResult
  const plannedLaps = useMemo(() => plannedLapsByQuest(displayResult), [displayResult])
  const servantsById = useMemo(() => new Map(servants?.map(s => [s.id, s]) ?? []), [servants])
  const questsById = useMemo(() => new Map(drops.quests.map(q => [q.id, q])), [drops.quests])
  const candidatesByClass = useMemo(
    () => new Map(MATERIAL_CLASS_NAMES.map(c => [c as string, bondQuestCandidates(drops.quests, activeCampaigns, c)])),
    [drops.quests, activeCampaigns],
  )
  const teapotStock = state.teapot.enabled ? state.teapot.stock : null
  const podFree = useMemo(
    () => ({ podFreeEndsAt: podFreeEndsAtByQuest(podFreePeriods, nowSec), nowSec, useApples: state.useApples }),
    [podFreePeriods, nowSec, state.useApples],
  )
  const { cards, summary } = useMemo(
    () => computeBondEstimates({ entries: state.entries, servantsById, candidatesByClass, questsById, teapotStock, podFree }),
    [state.entries, servantsById, candidatesByClass, questsById, teapotStock, podFree],
  )
  const actions = useBondActions(setState)
  const addServant = (servant: MaterialCatalogServant) =>
    actions.addEntry(newBondEntry(servant, defaultBondQuestId(candidatesByClass.get(servant.className) ?? []) ?? ''))
  return { state, cards, summary, questsById, plannedLaps, podFreeQuestIds, isLoading: drops.isLoading, addServant, ...actions }
}
