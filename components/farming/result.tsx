'use client'

import React, { useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { useSession } from 'next-auth/react'
import { useFarmingResult } from '../../hooks/use-farming-result'
import { Link } from '../common/link'
import { PageHeader } from '../common/page-header'
import { QuestTable } from './quest-table'
import { TweetIntent } from './tweet-intent'
import { ResultAccordion } from './result-accordion'
import { HistoryGraph } from '../dashboard/HistoryGraph'
import { ResultStatsBar } from './ResultStatsBar'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../ui/tabs'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { AlertTriangle } from 'lucide-react'
import { Item, Quest } from '../../interfaces/fgodrop'
import { Result } from '../../interfaces/api'
import { formatDate } from '../../lib/format-date'
import { resolveResultPodSummary } from '../../lib/farming/storm-pod'
import { PODS_PER_DAY } from '../../lib/bond/progress'
import { toast } from 'sonner'

const emptySubscribe = () => () => {}
const useIsMounted = () => {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
}

export type SkippedItemDisplay = {
  id: string
  name: string
}

type LocalResult = Omit<Result, 'items' | 'quests'> & {
  items: (Item & { count: number })[]
  quests: (Quest & { lap: number })[]
  skippedItems?: SkippedItemDisplay[]
}

type SkippedItemEntry = {
  id: string
  name: string
  count?: number
}

const resolveSkippedItemEntries = (result: LocalResult): SkippedItemEntry[] => {
  const baseItems: SkippedItemDisplay[] =
    result.skippedItems && result.skippedItems.length > 0
      ? result.skippedItems
      : (result.skipped_items ?? []).map((id) => ({ id, name: id }))

  return baseItems.map((item) => {
    const rawCount = result.params?.items?.[item.id]
    const count = typeof rawCount === 'number' && rawCount > 0 ? rawCount : undefined
    return {
      id: item.id,
      name: item.name || item.id,
      count,
    }
  })
}

const SkippedItemsBanner = ({
  entries,
  allSkipped,
}: {
  entries: SkippedItemEntry[]
  allSkipped: boolean
}) => {
  const { t } = useTranslation(['farming', 'common'])
  if (entries.length === 0) return null

  return (
    <Alert className="rounded-xl border-amber-400/60 bg-amber-50/80 px-5 py-4 text-foreground dark:border-amber-500/40 dark:bg-amber-950/30 [&>svg]:text-amber-700 dark:[&>svg]:text-amber-400">
      <AlertTriangle className="size-5 shrink-0" />
      <AlertTitle className="font-semibold">
        {t('skipped-items-title', '計算から除外されたアイテムがあります')}
      </AlertTitle>
      <AlertDescription className="mt-1 space-y-2 text-muted-foreground">
        <p>
          {allSkipped
            ? t(
                'skipped-items-all-excluded-description',
                '選択したクエストでドロップする対象アイテムがなかったため、以下のアイテムが計算から除外されました。'
              )
            : t(
                'skipped-items-description',
                '選択したクエストでドロップしないため、以下のアイテムを除外して計算しました。'
              )}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {entries.map((item) => (
            <span
              key={item.id}
              className="inline-flex items-center rounded-md border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-foreground tabular-nums"
            >
              {item.count != null
                ? t('skipped-items-chip-with-count', '{{name}} (必要数: {{count}})', {
                    name: item.name,
                    count: item.count,
                  })
                : item.name}
            </span>
          ))}
        </div>
      </AlertDescription>
    </Alert>
  )
}

type CommonProps = {
  createdAt?: string
  isOwner?: boolean
  isPublic?: boolean
  resultId?: string
}

export type PageProps =
  | (CommonProps & {
      apResult: LocalResult
      lapResult: LocalResult
      legacyResult?: undefined
      /** 目標B(ストック込み)の AP最小結果。batch_id ペアのときのみ設定。 */
      stockApResult?: LocalResult
      /** 目標B(ストック込み)の 周回数最小結果。batch_id ペアのときのみ設定。 */
      stockLapResult?: LocalResult
    })
  | (CommonProps & {
      legacyResult: LocalResult
      apResult?: undefined
      lapResult?: undefined
      stockApResult?: undefined
      stockLapResult?: undefined
    })

const PodBudgetEmptyNotice = ({ maxPods }: { maxPods: number }) => {
  const { t } = useTranslation(['farming', 'common'])
  return (
    <Alert className="rounded-xl border-amber-400/60 bg-amber-50/80 px-5 py-4 text-foreground dark:border-amber-500/40 dark:bg-amber-950/30 [&>svg]:text-amber-700 dark:[&>svg]:text-amber-400">
      <AlertTriangle className="size-5 shrink-0" />
      <AlertTitle className="font-semibold">
        {t('storm-pod-empty-title', 'ストーム・ポッドの上限により周回計画を組めませんでした')}
      </AlertTitle>
      <AlertDescription className="mt-1 text-muted-foreground">
        {maxPods === 0
          ? t(
              'storm-pod-empty-hint-none',
              'ストーム・ポッドを使わない設定では、必要な素材が落ちるクエストが足りませんでした。ポッド上限を増やすか「制限なし」に変更して再計算してください。',
            )
          : t(
              'storm-pod-empty-hint-cap',
              'ストーム・ポッド上限（{{max}}個）では必要数を集めきれませんでした。ポッド上限を増やすか「制限なし」に変更して再計算してください。',
              { max: maxPods },
            )}
      </AlertDescription>
    </Alert>
  )
}

const PodRoundingNotice = ({
  actualPods,
  maxPods,
}: {
  actualPods: number
  maxPods: number
}) => {
  const { t } = useTranslation(['farming', 'common'])
  return (
    <Alert className="rounded-xl border-amber-400/60 bg-amber-50/80 px-5 py-4 text-foreground dark:border-amber-500/40 dark:bg-amber-950/30 [&>svg]:text-amber-700 dark:[&>svg]:text-amber-400">
      <AlertTriangle className="size-5 shrink-0" />
      <AlertTitle className="font-semibold">
        {t(
          'storm-pod-rounding-notice-title',
          '周回数の切り上げによりポッド消費が上限を超えています',
        )}
      </AlertTitle>
      <AlertDescription className="mt-1 text-muted-foreground">
        {t(
          'storm-pod-rounding-notice-desc',
          '各クエストの周回数を1周単位に切り上げた結果、合計ポッド消費（{{actual}}個）が上限（{{max}}個）を上回りました。上限を広げるか、対象クエストを見直してください。',
          { actual: actualPods, max: maxPods },
        )}
      </AlertDescription>
    </Alert>
  )
}

const ResultPanel = ({
  result,
  progressPanel,
  hideStockBadge,
  isPublic,
}: {
  result: LocalResult
  progressPanel?: React.ReactNode
  // バッチペアの外側タブ([必要分|+ストック])配下では「ストック込み」がタブで明示されるため
  // パネル内バッジは重複。抑制する。
  hideStockBadge?: boolean
  isPublic?: boolean
}) => {
  const { t } = useTranslation(['farming', 'common'])
  const yen = Math.round(result.total_ap / 144 / 168 * 10000)
  const text = useFarmingResult(
    result.items,
    result.params.items,
    result.quests,
    result.total_lap,
    result.total_ap,
    yen
  )

  const skippedEntries = resolveSkippedItemEntries(result)
  const maxPods = result.params?.maxPods
  const podSummary = resolveResultPodSummary(result)

  if (!result.quests || result.quests.length === 0) {
    const hasMaxPods = typeof maxPods === 'number'
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold mt-8 mb-2">{t('結果が見つかりませんでした')}</h1>
        {hasMaxPods && <PodBudgetEmptyNotice maxPods={maxPods} />}
        {skippedEntries.length > 0 && (
          <SkippedItemsBanner entries={skippedEntries} allSkipped />
        )}
        {skippedEntries.length === 0 && !hasMaxPods && (
          <p>{t('新しく追加された素材のためドロップ率のデータがない場合などがあります。')}</p>
        )}
      </div>
    )
  }

  const showStockBadge = result.params?.stockIncluded === true && !hideStockBadge
  const showPodBadge = typeof maxPods === 'number'

  return (
    <div className="flex flex-col gap-12">
      {(showStockBadge || showPodBadge) && (
        <div className="flex flex-wrap items-center gap-2">
          {showStockBadge && (
            <Badge variant="outline" className="text-[10px]">
              {t('ストック込み')}
            </Badge>
          )}
          {showPodBadge && (
            <Badge variant="outline" className="text-[10px]">
              {maxPods === 0
                ? t('storm-pod-badge-none', 'ポッドなし')
                : t('storm-pod-badge-cap', 'ポッド上限 {{count}}個', { count: maxPods })}
            </Badge>
          )}
        </div>
      )}

      {progressPanel}

      {result.pod_budget_exceeded_by_rounding && typeof maxPods === 'number' && (
        <PodRoundingNotice actualPods={podSummary.totalPods} maxPods={maxPods} />
      )}

      <SkippedItemsBanner entries={skippedEntries} allSkipped={false} />

      <div className="c-card p-6 overflow-x-auto">
        <div className="c-settings-section-label mb-4 flex">
          {t('クエスト周回数')}
        </div>
        <div className="flex items-center justify-center">
          <QuestTable items={result.items} quests={result.quests} dropRates={result.drop_rates} />
        </div>
      </div>

      {isPublic !== false && (
        <div className="flex justify-center">
          <TweetIntent text={text} />
        </div>
      )}

      <div className="c-card p-6">
        <div className="c-settings-section-label mb-4 flex">
          {t('アイテム獲得数')}
        </div>
        <ResultAccordion items={result.items as any} params={result.params} />
      </div>
    </div>
  )
}

type ApLapTabsProps = {
  ap: LocalResult
  lap: LocalResult
  apYenVal: number
  lapYenVal: number
  hideStockBadge?: boolean
  isPublic?: boolean
}

// AP/LAP 内部タブ(消費AP最小/周回数最小の切り替え)。Page の外で定義してコンポーネント再生成を防ぐ。
const ApLapTabs = ({ ap, lap, apYenVal, lapYenVal, hideStockBadge, isPublic }: ApLapTabsProps) => {
  const { t } = useTranslation(['farming', 'common'])
  const apPods = resolveResultPodSummary(ap)
  const lapPods = resolveResultPodSummary(lap)
  const statsTooltips = {
    lap: t('tooltip-total-lap'),
    ap: t('tooltip-total-ap'),
    cost: t('tooltip-cost'),
    pods: t('tooltip-total-pods', 'ストーム・ポッドを消費するクエストの合計周回数です'),
    days: t(
      'tooltip-estimated-days',
      '自然回復APとストーム・ポッド配布（1日{{podsPerDay}}個＋月40個交換）から見積もった目安日数です',
      { podsPerDay: PODS_PER_DAY },
    ),
  }
  return (
    <Tabs defaultValue="ap">
      <TabsList className="mb-6">
        <TabsTrigger value="ap">消費AP 最小</TabsTrigger>
        <TabsTrigger value="lap">周回数 最小</TabsTrigger>
      </TabsList>
      <TabsContent value="ap">
        <ResultPanel
          result={ap}
          hideStockBadge={hideStockBadge}
          isPublic={isPublic}
          progressPanel={
            <ResultStatsBar
              totalLap={ap.total_lap}
              totalAp={ap.total_ap}
              yen={apYenVal}
              totalPods={apPods.totalPods}
              estimatedDays={apPods.estimatedDays}
              tooltips={statsTooltips}
            />
          }
        />
      </TabsContent>
      <TabsContent value="lap">
        <ResultPanel
          result={lap}
          hideStockBadge={hideStockBadge}
          isPublic={isPublic}
          progressPanel={
            <ResultStatsBar
              totalLap={lap.total_lap}
              totalAp={lap.total_ap}
              yen={lapYenVal}
              totalPods={lapPods.totalPods}
              estimatedDays={lapPods.estimatedDays}
              tooltips={statsTooltips}
            />
          }
        />
      </TabsContent>
    </Tabs>
  )
}

const ResultVisibilityControl = ({
  isPublic,
  onVisibilityChange,
  isUpdating,
}: {
  isPublic: boolean
  onVisibilityChange: (next: boolean) => void
  isUpdating: boolean
}) => {
  const { t } = useTranslation(['farming', 'common'])
  return (
    <div className="flex items-center gap-2 py-1 px-2.5 rounded border border-border bg-card/60 text-xs">
      <span className="font-medium text-muted-foreground">
        {t('farming-result-visibility-setting-label', '公開設定')}:
      </span>
      <Badge variant={isPublic ? 'secondary' : 'outline'} className="text-[10px] px-1.5 py-0">
        {isPublic
          ? t('farming-result-status-public', '公開中')
          : t('farming-result-status-private', '非公開')}
      </Badge>
      <Switch
        checked={isPublic}
        disabled={isUpdating}
        onCheckedChange={onVisibilityChange}
        size="sm"
        className="gold-switch ml-1"
        aria-label={t('farming-result-visibility-toggle-aria', '公開・非公開の切り替え')}
      />
    </div>
  )
}

const ResultHeader = ({
  formattedDate,
  isOwner,
  isPublic,
  onVisibilityChange,
  isUpdating,
  showHistoryLink,
}: {
  formattedDate: string
  isOwner?: boolean
  isPublic: boolean
  onVisibilityChange: (next: boolean) => void
  isUpdating: boolean
  showHistoryLink: boolean
}) => {
  const { t } = useTranslation(['farming', 'common'])
  return (
    <PageHeader
      className="flex flex-wrap items-center justify-between gap-3"
      en="RESULT"
      title={
        <>
          {t('計算結果')}
          {formattedDate && (
            <span className="text-xs font-normal text-muted-foreground ml-3" style={{ opacity: 0.8 }}>
              (計算日時: {formattedDate})
            </span>
          )}
        </>
      }
      aside={
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {isOwner && (
            <ResultVisibilityControl
              isPublic={isPublic}
              onVisibilityChange={onVisibilityChange}
              isUpdating={isUpdating}
            />
          )}
          {showHistoryLink && (
            <Link href="/farming/history" className="c-back-btn">{t('計算履歴')}</Link>
          )}
        </div>
      }
    />
  )
}

const LegacyResultView = ({
  result,
  isPublic,
}: {
  result: LocalResult
  isPublic: boolean
}) => {
  const { t } = useTranslation(['farming', 'common'])
  const podSummary = resolveResultPodSummary(result)
  return (
    <ResultPanel
      result={result}
      isPublic={isPublic}
      progressPanel={
        <ResultStatsBar
          totalLap={result.total_lap}
          totalAp={result.total_ap}
          yen={Math.round(result.total_ap / 144 / 168 * 10000)}
          totalPods={podSummary.totalPods}
          estimatedDays={podSummary.estimatedDays}
          tooltips={{
            lap: t('tooltip-total-lap'),
            ap: t('tooltip-total-ap'),
            cost: t('tooltip-cost'),
            pods: t('tooltip-total-pods', 'ストーム・ポッドを消費するクエストの合計周回数です'),
            days: t(
              'tooltip-estimated-days',
              '自然回復APとストーム・ポッド配布（1日{{podsPerDay}}個＋月40個交換）から見積もった目安日数です',
              { podsPerDay: PODS_PER_DAY },
            ),
          }}
        />
      }
    />
  )
}

const BatchResultView = ({
  apResult,
  lapResult,
  stockApResult,
  stockLapResult,
  isPublic,
}: {
  apResult: LocalResult
  lapResult: LocalResult
  stockApResult?: LocalResult
  stockLapResult?: LocalResult
  isPublic: boolean
}) => {
  const apYen = Math.round((apResult.total_ap / 144 / 168) * 10000)
  const lapYen = Math.round((lapResult.total_ap / 144 / 168) * 10000)
  const stockApYen = stockApResult ? Math.round((stockApResult.total_ap / 144 / 168) * 10000) : 0
  const stockLapYen = stockLapResult ? Math.round((stockLapResult.total_ap / 144 / 168) * 10000) : 0

  if (stockApResult && stockLapResult) {
    return (
      <Tabs defaultValue="required">
        <TabsList className="mb-6">
          <TabsTrigger value="required">必要分</TabsTrigger>
          <TabsTrigger value="stock">+ストック</TabsTrigger>
        </TabsList>
        <TabsContent value="required">
          <ApLapTabs ap={apResult} lap={lapResult} apYenVal={apYen} lapYenVal={lapYen} hideStockBadge isPublic={isPublic} />
        </TabsContent>
        <TabsContent value="stock">
          <ApLapTabs ap={stockApResult} lap={stockLapResult} apYenVal={stockApYen} lapYenVal={stockLapYen} hideStockBadge isPublic={isPublic} />
        </TabsContent>
      </Tabs>
    )
  }

  return <ApLapTabs ap={apResult} lap={lapResult} apYenVal={apYen} lapYenVal={lapYen} isPublic={isPublic} />
}

const useResultVisibility = (resultId?: string, initialPublic = true) => {
  const { t } = useTranslation(['farming', 'common'])
  const [isPublicState, setIsPublicState] = useState(initialPublic)
  const [isUpdating, setIsUpdating] = useState(false)

  const handleVisibilityChange = async (nextPublic: boolean) => {
    if (!resultId) return
    setIsUpdating(true)
    setIsPublicState(nextPublic)
    try {
      const res = await fetch(`/api/farming/results/${resultId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublic: nextPublic }),
      })
      if (!res.ok) {
        throw new Error('Failed to update')
      }
    } catch (e) {
      console.error(e)
      setIsPublicState(!nextPublic)
      toast.error(t('farming-result-visibility-update-error', '公開設定の更新に失敗しました'))
    } finally {
      setIsUpdating(false)
    }
  }

  return { isPublic: isPublicState, isUpdating, handleVisibilityChange }
}

export const Page = ({
  apResult,
  lapResult,
  legacyResult,
  createdAt,
  stockApResult,
  stockLapResult,
  isOwner,
  isPublic,
  resultId,
}: PageProps) => {
  const { t } = useTranslation(['farming', 'common'])
  const isMounted = useIsMounted()
  const formattedDate = isMounted ? formatDate(createdAt) : ''
  // 計算履歴はログインユーザーだけのもの。確認中・未ログインでは導線もグラフも出さない。
  const { status } = useSession()
  const isAuthenticated = status === 'authenticated'
  const {
    isPublic: isPublicState,
    isUpdating,
    handleVisibilityChange,
  } = useResultVisibility(resultId, isPublic !== false)

  return (
    <div className="c-page">
      <div className="c-page-inner">
        <ResultHeader
          formattedDate={formattedDate}
          isOwner={isOwner}
          isPublic={isPublicState}
          onVisibilityChange={handleVisibilityChange}
          isUpdating={isUpdating}
          showHistoryLink={isAuthenticated}
        />

        {legacyResult ? (
          <LegacyResultView result={legacyResult} isPublic={isPublicState} />
        ) : (
          <BatchResultView
            apResult={apResult}
            lapResult={lapResult}
            stockApResult={stockApResult}
            stockLapResult={stockLapResult}
            isPublic={isPublicState}
          />
        )}

        {isAuthenticated && (
          <div className="mt-12">
            <HistoryGraph />
          </div>
        )}

        <div style={{ textAlign: 'center', marginTop: 32 }}>
          <Link href="/farming/manual" className="c-back-btn">{t('戻って条件を調整する')}</Link>
        </div>
      </div>
    </div>
  )
}
