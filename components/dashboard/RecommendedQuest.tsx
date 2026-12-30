'use client'

import React, { useMemo } from 'react'
import { Loader2, Info, ArrowRight } from 'lucide-react'
import NextLink from 'next/link'
import { useTranslation } from 'react-i18next'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { QuestIdentity } from '../common/QuestIdentity'
import { ItemIdentity } from '../common/ItemIdentity'
import { useDrops } from '../../hooks/use-drops'
import { useRecentResult } from '../../hooks/use-recent-result'
import { useRequiredMaterials } from '../../hooks/use-required-materials'
import { useSpotIcons } from '../../hooks/use-spot-icons'
import { useDashboardResult } from '../../hooks/use-dashboard-result'
import { useDashboardSortMode } from '../../hooks/use-dashboard-sort-mode'
import { useDashboardMeta } from '../../hooks/use-dashboard-meta'
import { useActiveCampaigns } from '../../hooks/use-active-campaigns'
import { usePodFreeQuests } from '../../hooks/use-pod-free-quests'
import { isBothResult, Quest } from '../../interfaces/api'
import { questConsumesPod } from '../../lib/quest-consumes-pod'
import {
  getRecommendedQuestEmptyGuide,
  getRecommendedQuestPriorityLaps,
} from '../../lib/recommended-quest-priority'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'

const SORT_MODE_STORAGE_KEY = STORAGE_KEYS.DASHBOARD_RECOMMENDED_QUEST_SORT_MODE

const getDividerLabel = (sortMode: 'laps' | 'ap', tier: number): string | null => {
  if (sortMode === 'ap') return tier === 2 ? 'その他' : null
  switch (tier) {
    case 1:
      return '冠位研鑽戦'
    case 2:
      return 'オーディール・コール'
    case 3:
      return 'その他'
    default:
      return null
  }
}

type RecommendedQuestRowProps = {
  index: number
  quest: Quest
  topItems: { id: string; icon?: string; name: string }[]
  rate?: number
  lap: number
  dividerLabel: string | null
  originalAp?: number
  spotIcon?: string
  podFreeQuestIds: ReadonlySet<string>
}

const RecommendedQuestRow: React.FC<RecommendedQuestRowProps> = ({
  index,
  quest,
  topItems,
  rate,
  lap,
  dividerLabel,
  originalAp,
  spotIcon,
  podFreeQuestIds,
}) => {
  const consumesPod = questConsumesPod(quest.area)
  const isPodFreeQuest = consumesPod && podFreeQuestIds.has(quest.id)
  return (
    <>
      {dividerLabel && (
        <div className="flex items-center gap-2 text-[9px] font-semibold tracking-wider uppercase" style={{ color: 'var(--text3)' }}>
          <div className="flex-1 h-px" style={{ background: 'rgba(154,114,36,0.25)' }} />
          <span>{dividerLabel}</span>
          <div className="flex-1 h-px" style={{ background: 'rgba(154,114,36,0.25)' }} />
        </div>
      )}
      <NextLink
        href={`/quests/${quest.id}`}
        className="u-fgo-card flex items-center gap-2 py-3 px-4 rounded-md transition-all duration-200 cursor-pointer no-underline hover:no-underline hover:-translate-y-0.5"
        style={{ borderLeft: '3px solid var(--gold)' }}
      >
        <span className="w-3 text-[11px] font-bold tabular-nums select-none text-right flex-shrink-0" style={{ color: 'var(--text3)' }}>
          {index + 1}
        </span>
        <QuestIdentity
          area={quest.area}
          name={quest.name}
          ap={quest.ap}
          originalAp={originalAp}
          spotIcon={spotIcon}
          className="flex-1"
          consumesPod={consumesPod}
          podFree={isPodFreeQuest}
        />
        <div className="flex items-center gap-1 flex-shrink-0">
          {topItems[0] && (
            <ItemIdentity icon={topItems[0].icon} name={topItems[0].name} size={22} />
          )}
          {topItems.slice(1, 5).map((item) => (
            <ItemIdentity key={item.id} icon={item.icon} name={item.name} size={22} className="hidden sm:flex" />
          ))}
        </div>
        <div className="self-stretch w-px flex-shrink-0 mx-1" style={{ background: 'rgba(154,114,36,0.15)' }} />
        <p className="text-[10px] font-semibold flex-shrink-0 whitespace-nowrap" style={{ color: 'var(--gold)' }}>
          {lap ? `あと${lap}周で達成！` : `ドロップ率 ${Math.round((rate || 0) * 100)}%`}
        </p>
      </NextLink>
    </>
  )
}

export const RecommendedQuest: React.FC = () => {
  const { t } = useTranslation(['dashboard'])
  // 必要数は育成ぶんとクラススコアぶんの合算（育成ぶんがまだ無い端末の移行もここで走る）
  const { total: materialResult } = useRequiredMaterials()
  const drops = useDrops()
  const { items, quests, drop_rates, isLoading: dropsLoading } = drops
  const { result: recentResult, loading: resultLoading } = useRecentResult()
  const { data: dashboardMeta } = useDashboardMeta()
  // Reuse 30-min bucketed nowSec from useActiveCampaigns so pod-free state stays
  // stable across renders (Date.now() in render is impure per react-hooks/purity).
  const { nowSec } = useActiveCampaigns(drops.campaigns)
  const podFree = usePodFreeQuests(dashboardMeta?.podFreePeriods, nowSec)
  const campaignAdjustedResult = useDashboardResult(
    recentResult,
    dropsLoading ? null : drops,
    podFree.isActive ? podFree.questIds : undefined,
  )
  const displayResult = campaignAdjustedResult ?? recentResult
  const [sortMode, setSortMode] = useDashboardSortMode(SORT_MODE_STORAGE_KEY, drops.campaigns)

  const recommendations = useMemo(() => {
    if (dropsLoading || !items || !items.length || !quests || !drop_rates) return []

    if (displayResult) {
      const targetQuests = isBothResult(displayResult) ? displayResult.lap.quests : displayResult.quests
      const targetItems = isBothResult(displayResult) ? displayResult.lap.items : displayResult.items
      const targetDropRates = isBothResult(displayResult) ? displayResult.lap.drop_rates : displayResult.drop_rates

      if (targetQuests && targetQuests.length > 0) {
        const isApDiscounted = (q: Quest) => {
          const original = quests?.find((qq) => qq.id === q.id)?.ap
          return original != null && q.ap < original
        }
        const getPriorityLaps = (q: Quest) =>
          getRecommendedQuestPriorityLaps(q, podFree.isActive ? podFree.questIds : new Set())
        const getPriorityAp = (q: Quest) => (isApDiscounted(q) ? 1 : 2)
        const getPriority = sortMode === 'ap' ? getPriorityAp : getPriorityLaps
        return targetQuests
          .sort((a, b) => {
            const pa = getPriority(a), pb = getPriority(b)
            if (pa !== pb) return pa - pb
            return b.lap - a.lap
          })
          .slice(0, 4)
          .map((q: Quest) => {
            const relatedRates = targetDropRates.filter(dr => dr.quest_id === q.id)
            const topRates = relatedRates
              .filter(dr => targetItems.some(ti => ti.id === dr.item_id))
              .sort((a, b) => b.drop_rate - a.drop_rate)
              .slice(0, 5)
            const topItems = topRates
              .map(dr => items.find(i => i.id === dr.item_id))
              .filter((x): x is NonNullable<typeof x> => Boolean(x))
            const bestRate = topRates[0] || relatedRates[0]
            return {
              id: q.id,
              topItems,
              quest: q,
              rate: bestRate?.drop_rate,
              lap: q.lap,
              isRecent: true,
              tier: getPriority(q),
            }
          })
      }
    }

    return []
  }, [items, quests, drop_rates, dropsLoading, displayResult, sortMode, podFree.isActive, podFree.questIds])

  // aaQuestId comes from drops quests (result quests may not carry it)
  const spotIcons = useSpotIcons(
    recommendations.map(r => {
      if (!r.quest) return null
      const aaQuestId = r.quest.aaQuestId ?? quests?.find(q => q.id === r.quest.id)?.aaQuestId
      return { id: r.quest.id, aaQuestId }
    })
  )

  if (dropsLoading || resultLoading) {
    return (
      <div className="flex flex-col gap-6">
        <div className="u-section-header">
          <h2 className="u-section-header-title">{t('周回予定クエスト')}</h2>
          <div className="u-section-header-line" />
        </div>
        <div className="p-4 text-center">
          <Loader2 className="animate-spin mx-auto" style={{ color: 'var(--gold)' }} />
        </div>
      </div>
    )
  }

  // 周回計算の結果が無いときは不足を見ないクエストを出さず、目標入力か周回計算へ誘導する (#262)
  if (!recentResult) {
    const guide = getRecommendedQuestEmptyGuide(materialResult)
    return (
      <div className="flex flex-col gap-3">
        <div className="u-section-header">
          <h2 className="u-section-header-title">{t('推奨周回クエスト')}</h2>
          <div className="u-section-header-line" />
        </div>
        <div className="u-fgo-card flex flex-col items-start gap-3 py-4 px-4 rounded-md">
          <p className="text-sm" style={{ color: 'var(--text2)' }}>
            {guide === 'solve'
              ? t('recommended-quest-empty-solve', '周回数を求めると、ここにおすすめのクエストが出ます。')
              : t('recommended-quest-empty-goal', '育成目標を入れると、ここにおすすめのクエストが出ます。')}
          </p>
          <NextLink
            href={guide === 'solve' ? '/material/result' : '/material'}
            className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-md text-[13px] font-semibold no-underline hover:no-underline"
            style={{ background: 'var(--gold)', color: 'white' }}
          >
            {guide === 'solve'
              ? t('recommended-quest-empty-solve-cta', '周回数を求める')
              : t('recommended-quest-empty-goal-cta', '育成目標を入れる')}
            <ArrowRight size={14} />
          </NextLink>
        </div>
      </div>
    )
  }

  if (recommendations.length === 0) return null

  return (
    <div className="flex flex-col gap-3">
      <div className="u-section-header">
        <h2 className="u-section-header-title">
          {t('周回予定クエスト')}
        </h2>
        <Tooltip>
          <TooltipTrigger className="flex-shrink-0 -ml-2 cursor-default" style={{ color: 'var(--text3)' }}>
            <Info size={13} />
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-[240px] text-left leading-relaxed">
            {sortMode === 'ap'
              ? '直近の計算結果のクエスト Top 4。AP割引対象クエストを最上位、その他をその下に並べ、同優先度内は予定周回数が多い順。'
              : '直近の計算結果のクエスト Top 4。優先順：冠位研鑽戦 → オーディール・コール → その他。ストームポッド消費を促す並びです。同優先度内は予定周回数が多い順。'}
            <span className="block mt-1 opacity-75">AP半減などのキャンペーン情報は最大30分程度の遅れで反映されます。</span>
          </TooltipContent>
        </Tooltip>
        {recentResult && (
          <ToggleGroup
            value={[sortMode]}
            onValueChange={(values: string[]) => {
              const next = values[0]
              if (next === 'laps' || next === 'ap') setSortMode(next)
            }}
            size="sm"
            spacing={0}
            aria-label="並び替え基準"
            className="ml-2 rounded-md bg-[color:var(--bg2)] shadow-[inset_0_0_0_1px_var(--gold-dim)] overflow-hidden"
          >
            <ToggleGroupItem
              value="laps"
              aria-label="周回数優先"
              className="h-7 px-3 rounded-none! text-[10px] font-semibold tracking-wide text-[color:var(--text3)] transition-colors hover:text-[color:var(--gold)] hover:bg-[color:var(--accent)] data-[pressed]:bg-[color:var(--gold)] data-[pressed]:text-white aria-pressed:bg-[color:var(--gold)] aria-pressed:text-white"
            >
              周回数
            </ToggleGroupItem>
            <ToggleGroupItem
              value="ap"
              aria-label="AP優先"
              className="h-7 px-3 rounded-none! text-[10px] font-semibold tracking-wide text-[color:var(--text3)] transition-colors hover:text-[color:var(--gold)] hover:bg-[color:var(--accent)] data-[pressed]:bg-[color:var(--gold)] data-[pressed]:text-white aria-pressed:bg-[color:var(--gold)] aria-pressed:text-white"
            >
              AP
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        <div className="u-section-header-line" />
      </div>

      <div className="flex flex-col gap-3">
        {recommendations.map((r, index) => {
          const { id, topItems, quest, rate, lap, tier } = r
          if (!quest) return null
          const originalAp = quests?.find(q => q.id === quest.id)?.ap
          const prevTier = index > 0 ? recommendations[index - 1].tier : undefined
          const showDivider = prevTier !== undefined && tier !== prevTier
          const dividerLabel = showDivider ? getDividerLabel(sortMode, tier) : null
          return (
            <RecommendedQuestRow
              key={id}
              index={index}
              quest={quest}
              topItems={topItems}
              rate={rate}
              lap={lap}
              dividerLabel={dividerLabel}
              originalAp={originalAp}
              spotIcon={spotIcons[quest.id]}
              podFreeQuestIds={podFree.questIds}
            />
          )
        })}
      </div>
    </div>
  )
}
