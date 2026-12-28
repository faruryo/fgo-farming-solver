'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ImageUp, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { countsOrEmpty, useLocalStorage } from '../../hooks/use-local-storage'
import { useStockTarget } from '../../hooks/use-stock-target'
import { useQuestTree } from '../../hooks/use-quest-tree'
import { useExcludedQuests } from '../../hooks/use-excluded-quests'
import { useChecked } from '../../hooks/use-checked-from-quest-state'
import { useCheckboxTree } from '../../hooks/use-checkbox-tree'
import { parsePossessionInput } from '../../lib/possession-count'
import { EnrichedItem } from '../../lib/get-items'
import { Quest } from '../../interfaces/fgodrop'
import { groupBy } from '../../utils/group-by'
import { buffer, computeFiniteTarget } from '../../lib/quest-efficiency'
import { useSession } from 'next-auth/react'
import { parseStoredDefaultPublic, submitSolve } from '../../lib/farming/submit-solve'
import {
  buildSolveParams,
  toStockItemLike,
} from '../../lib/farming/build-solve-params'
import { useStormPodBudget } from '../../hooks/use-storm-pod-budget'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { useRequiredMaterials } from '../../hooks/use-required-materials'
import { sumClassScoreMaterials } from '../../lib/class-score/sum'
import { mergeMaterials } from '../../lib/class-score/merge-materials'
import { servantResultWithQuery } from '../../lib/required-materials'
import { CheckboxTree } from '../common/checkbox-tree'
import { CollapsibleSection } from '../common/collapsible-section'
import { PageHeader } from '../common/page-header'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { StockTargetSettings } from '../common/StockTargetSettings'
import { FarmingPurposeSelector } from '../common/FarmingPurposeSelector'
import {
  StormPodBudgetControl,
  StormPodBudgetStatusBadge,
} from '../common/StormPodBudgetControl'
import { PossessionImportDialog } from '../common/possession-import/PossessionImportDialog'
import { MaterialSelectionAdvisor } from './material-selection-advisor'

export type MaterialResultProps = {
  items: EnrichedItem[]
  quests: Quest[]
  locale?: string
}

// priority floor で largeCategory を決定（get-items.ts と同じロジック）
const LARGE_SECTIONS = [
  { floor: 1, label: 'スキル石', color: '#5566aa' }, // 輝石/魔石/秘石
  { floor: 2, label: '強化素材', color: '#7a5c34' }, // 汎用強化素材
  { floor: 3, label: 'モニュピ', color: '#9a7224' }, // ピース/モニュメント
]
// 育成と無関係なため必要数画面に表示しないアイテム(Atlas ID)。
const EXCLUDED_ITEM_IDS = new Set([7998]) // 聖杯の雫

const bgColor = (bg: string) =>
  bg === 'bronze' ? '#b06030' : bg === 'silver' ? '#6878a8' : '#9a7224'

type MatCardProps = {
  item: EnrichedItem
  required: number
  trainingRequired: number
  classScoreRequired?: number
  owned: number | undefined
  deficiency: number
  rarityColor: string
  onChange: (id: string, val: number | undefined) => void
  stockEnabled?: boolean
  stockBufferAmount?: number
}

import { getItemIconUrl } from '../../lib/get-item-icon-url'

const MatCard = ({
  item,
  required,
  trainingRequired,
  classScoreRequired,
  owned,
  deficiency,
  rarityColor,
  onChange,
  stockEnabled,
  stockBufferAmount,
}: MatCardProps) => {
  const { t } = useTranslation('material')
  const [editing, setEditing] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const isShort = deficiency > 0
  const isMet = deficiency === 0 && required > 0

  useEffect(() => {
    if (editing && cardRef.current) {
      cardRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [editing])

  return (
    <div
      ref={cardRef}
      className={`c-mat-card${isShort ? ' short' : isMet ? ' met' : ''}`}
      style={{ '--rarity-color': rarityColor } as React.CSSProperties}
    >
      {isMet && <div className="c-mat-met-badge">✓</div>}
      <div className="c-mat-icon-area">
        {item.icon ? (
          <Image
            src={getItemIconUrl(item.icon)}
            alt={item.name}
            width={48}
            height={48}
            className="c-mat-icon"
          />
        ) : (
          <div className="c-mat-icon-placeholder" />
        )}
        {isShort && <div className="c-mat-short-badge">−{deficiency}</div>}
      </div>
      <div className="c-mat-name">{item.name}</div>

      <div className="c-mat-counts">
        <div className="c-mat-count-row">
          <span className="c-mat-count-label">必要</span>
          <span className="c-mat-count-val required">{required}</span>
          {classScoreRequired != null && classScoreRequired > 0 && (
            <span
              style={{ fontSize: 10, color: 'var(--text3)', marginLeft: 4 }}
            >
              {t('class-score-breakdown-note', '(内CS: {{amount}})', {
                amount: classScoreRequired,
              })}
            </span>
          )}
          {stockEnabled && (stockBufferAmount ?? 0) > 0 && (
            <span
              style={{ fontSize: 10, color: 'var(--text3)', marginLeft: 4 }}
            >
              {t(
                'advisor-required-buffer-note-purpose',
                '(育成 {{training}} / 在庫基準 {{buffer}} の大きい方)',
                { training: trainingRequired, buffer: stockBufferAmount },
              )}
            </span>
          )}
        </div>
        <div className="c-mat-count-row">
          <span className="c-mat-count-label">所持</span>
          {editing ? (
            <input
              className="c-mat-count-input"
              type="number"
              defaultValue={owned ?? ''}
              min={0}
              autoFocus
              onBlur={(e) => {
                // 空欄は未入力として扱い、0 個として保存しない。
                onChange(item.id.toString(), parsePossessionInput(e.target.value))
                setEditing(false)
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          ) : (
            <span
              className={`c-mat-count-val owned${isShort ? ' insufficient' : ''}`}
              tabIndex={0}
              onClick={() => setEditing(true)}
              onFocus={() => setEditing(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setEditing(true)
                }
              }}
            >
              {owned ?? '—'}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export const Result = ({ items = [], quests = [] }: MaterialResultProps) => {
  const { t } = useTranslation('material')
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryString = searchParams?.toString() ?? ''
  // URL のクエリの必要数。表示に使うだけで保存しない。
  const queryAmounts = useMemo(
    () =>
      Object.fromEntries(
        Array.from(new URLSearchParams(queryString).entries()).map(([k, v]) => [
          k,
          parseInt(v) || 0,
        ]),
      ),
    [queryString],
  )
  const required = useRequiredMaterials()
  // クエリ付きで開いたときは、今の状態から求めた育成ぶんが空（または未確定）ならクエリの値を育成ぶんとして使う。
  const { amounts, classScoreAmounts } = useMemo(() => {
    if (Object.keys(queryAmounts).length === 0) {
      return { amounts: required.total, classScoreAmounts: required.classScore }
    }
    const cs = sumClassScoreMaterials(required.classScoreState)
    return {
      amounts: mergeMaterials(servantResultWithQuery(required.computedServant, queryAmounts), cs),
      classScoreAmounts: cs,
    }
  }, [queryAmounts, required])

  const {
    purpose,
    stockEnabled,
    stockBuffer: resolvedStockBuffer,
  } = useStockTarget()

  // 表示・計算対象のアイテム。stock ON 時はバッファ込みの所持トラッキングのため
  // 全アイテムを対象にする(育成必要数=0 でも buffer 目標があるため)。
  // stock OFF 時は従来どおり育成必要分(amounts に含まれる)のみ。
  const trackedItems = useMemo(
    () =>
      (stockEnabled
        ? items
        : items.filter((item) => item.id.toString() in amounts)
      ).filter((item) => !EXCLUDED_ITEM_IDS.has(Number(item.id))),
    [stockEnabled, amounts, items],
  )

  const [possession, setPossession] = useLocalStorage<
    Record<string, number | undefined>
  >(
    STORAGE_KEYS.POSSESSION,
    {},
    // 開いただけで保存しない。未入力の素材を 0 個として書くと、
    // 在庫確保の「未入力は対象外」の判定が効かなくなる。
    { lazyWrite: true, onGet: countsOrEmpty, repairOnGet: true },
  )

  // 表示フィルタ: all=全て / short=不足(必要数未達) / stock=ストック不足(必要数+buffer未達)。
  // stock は stockEnabled のときだけ選べる。
  const [filterMode, setFilterMode] = useState<'all' | 'short' | 'stock'>('all')
  const [stockOpen, setStockOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
    if (window.location.hash === '#advisor') {
      // hash 付きで直接遷移した場合、mount 後にアドバイザーセクションへスクロール。
      requestAnimationFrame(() => {
        document
          .getElementById('advisor')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    }
  }, [])

  const hasEnteredPossession = useCallback(
    (id: string) => purpose !== 'reserve' || Object.hasOwn(possession, id),
    [purpose, possession],
  )

  const deficiencies = useMemo(
    () =>
      Object.fromEntries(
        trackedItems.map((item) => {
          const id = item.id.toString()
          if (!hasEnteredPossession(id)) return [id, 0]
          return [
            id,
            Math.max(
              0,
              (Reflect.get(amounts, id) ?? 0) -
                (Reflect.get(possession, id) ?? 0),
            ),
          ]
        }),
      ),
    [amounts, possession, trackedItems, hasEnteredPossession],
  )

  // ストック不足(目標B): max(0, 必要数+buffer−所持)。stock OFF 時は deficiencies と一致。
  const stockDeficiencies = useMemo(
    () =>
      Object.fromEntries(
        trackedItems.map((item) => {
          const id = item.id.toString()
          if (!hasEnteredPossession(id)) return [id, 0]
          return [
            id,
            Math.max(
              0,
              computeFiniteTarget(
                toStockItemLike(item),
                Reflect.get(amounts, id) ?? 0,
                resolvedStockBuffer,
                purpose === 'reserve' ? 'reserve' : 'training',
              ) - (Reflect.get(possession, id) ?? 0),
            ),
          ]
        }),
      ),
    [
      amounts,
      possession,
      trackedItems,
      resolvedStockBuffer,
      purpose,
      hasEnteredPossession,
    ],
  )

  const shortageDeficiencies = stockEnabled ? stockDeficiencies : deficiencies

  // stock を OFF にしたら「ストック不足」フィルタは選べないので不足にフォールバック。
  useEffect(() => {
    if (!stockEnabled && filterMode === 'stock') setFilterMode('short')
  }, [stockEnabled, filterMode])

  const onChange = useCallback(
    (id: string, val: number | undefined) => {
      setPossession((prev) => {
        if (Reflect.get(prev, id) === val) return prev
        // 未入力はキーごと消す（undefined を残すと Object.hasOwn が入力済みと判定する）。
        const rest = Object.fromEntries(
          Object.entries(prev).filter(([key]) => key !== id),
        )
        return val === undefined ? rest : { ...rest, [id]: val }
      })
    },
    [setPossession],
  )

  // PossessionImportDialog は常時マウントされ、Result は所持数入力のたびに再レンダー
  // される。items を毎回 map し直すと閉じている間もダイアログ側の Map 再構築を招くため
  // メモ化して参照を固定する。
  const importItems = useMemo(
    () =>
      items.map((item) => ({
        id: item.id.toString(),
        name: item.name,
        icon: item.icon,
        atlasId: item.id,
      })),
    [items],
  )

  // 周回対象クエスト選択(/farming と同じ組み合わせ)。goSolver への配線は別タスク。
  const { tree: questTree } = useQuestTree(quests)
  const questIds = useMemo(() => quests.map(({ id }) => id), [quests])
  const [checkedQuests, setCheckedQuests] = useExcludedQuests(questIds)
  const [selectedQuests, setSelectedQuests] = useChecked(
    questIds,
    checkedQuests,
    setCheckedQuests,
  )
  const {
    checked: checkedQuestTree,
    onCheck: onCheckQuest,
    expanded: expandedQuests,
    onExpand: onExpandQuests,
  } = useCheckboxTree(questTree, selectedQuests, setSelectedQuests)

  // 在庫確保では、所持数を入力済みの素材だけを在庫基準まで集める。
  // 未入力を 0 個扱いして全素材へ目標を広げない。
  const solverItems = useMemo(
    () =>
      trackedItems.filter((item) =>
        Object.hasOwn(
          purpose === 'reserve' ? possession : amounts,
          item.id.toString(),
        ),
      ),
    [trackedItems, amounts, possession, purpose],
  )

  const { maxPods, setMaxPods } = useStormPodBudget()

  const {
    needsItemTarget,
    needsQuestSelection,
    params: solveParams,
  } = useMemo(
    () =>
      buildSolveParams({
        solverItems,
        amounts,
        possession,
        purpose,
        resolvedStockBuffer,
        items,
        checkedQuests,
        maxPods,
      }),
    [
      solverItems,
      amounts,
      possession,
      purpose,
      resolvedStockBuffer,
      items,
      checkedQuests,
      maxPods,
    ],
  )

  const { status } = useSession()
  const [isLoading, setIsLoading] = useState(false)

  const goSolver = useCallback(async () => {
    if (!solveParams) return

    setIsLoading(true)
    try {
      const isPublic =
        status === 'authenticated'
          ? parseStoredDefaultPublic(
              localStorage.getItem(STORAGE_KEYS.FARMING_RESULT_DEFAULT_PUBLIC),
            )
          : true
      solveParams.set('isPublic', String(isPublic))
      await submitSolve(solveParams, router, status === 'authenticated')
    } catch (e) {
      // submitSolve が reject するのは fetch 自体の失敗時のみ(不正レスポンスは
      // 内部で /500 へ遷移する)。ここで拾わないとローディング表示が固まったまま
      // 再送信できなくなるため、ローディング解除だけは確実に行う。
      console.error('[material/result] solve submission failed:', e)
    } finally {
      setIsLoading(false)
    }
  }, [solveParams, router, status])

  const displayedItems =
    filterMode === 'short'
      ? trackedItems.filter(
          (item) => shortageDeficiencies[item.id.toString()] > 0,
        )
      : filterMode === 'stock' && stockEnabled
        ? trackedItems.filter(
            (item) => stockDeficiencies[item.id.toString()] > 0,
          )
        : trackedItems

  const itemsByFloor = useMemo(
    () =>
      groupBy(
        [...displayedItems].sort((a, b) => a.priority - b.priority),
        (item) => String(Math.floor(item.priority / 100)),
      ) as Partial<Record<string, EnrichedItem[]>>,
    [displayedItems],
  )

  // floor 1〜3(スキル石/強化素材/モニュピ)に加え、それ以外の floor
  // (伝承結晶・特殊素材など)も「その他」へまとめて必ず描画する(取りこぼし防止)。
  const sections = useMemo(() => {
    const known = new Set(LARGE_SECTIONS.map((s) => s.floor))
    const base = LARGE_SECTIONS.map((s) => ({
      key: String(s.floor),
      label: s.label,
      color: s.color,
      items: itemsByFloor[String(s.floor)] ?? [],
    }))
    // クラススコア素材（星光の砂: 50, 新星のトーチ: 51, 明星のトーチ: 52, 極星のトーチ: 53）
    const classScoreItemIds = new Set(['50', '51', '52', '53'])
    const classScoreItems = Object.entries(itemsByFloor)
      .filter(([floor]) => !known.has(Number(floor)))
      .flatMap(([, arr]) => arr ?? [])
      .filter((item) => classScoreItemIds.has(item.id.toString()))
      .sort((a, b) => a.priority - b.priority)
    if (classScoreItems.length > 0) {
      base.push({
        key: 'classScore',
        label: t('class-score-materials', 'クラススコア素材'),
        color: '#8b5cf6',
        items: classScoreItems,
      })
    }

    // floor 1〜3 以外(QP=floor0 / 聖杯=floor4 / 星光の砂等=floor10…)のうち、
    // 「その他」は当面 QP のみ表示する(聖杯・特殊素材等は出さない)。
    // これらは toApiItemId が空=ソルバー対象外で、表示・所持トラッキング専用。
    const otherItems = Object.entries(itemsByFloor)
      .filter(([floor]) => !known.has(Number(floor)))
      .flatMap(([, arr]) => arr ?? [])
      .filter((item) => item.type === 'qp')
      .sort((a, b) => a.priority - b.priority)
    if (otherItems.length > 0) {
      base.push({
        key: 'other',
        label: 'その他',
        color: 'var(--steel)',
        items: otherItems,
      })
    }
    return base.filter((s) => s.items.length > 0)
  }, [itemsByFloor, t])

  const countableItems = useMemo(
    () =>
      purpose === 'reserve'
        ? trackedItems.filter((item) =>
            Object.hasOwn(possession, item.id.toString()),
          )
        : trackedItems,
    [purpose, trackedItems, possession],
  )

  const totalShort = countableItems.filter(
    (item) => shortageDeficiencies[item.id.toString()] > 0,
  ).length
  // ストック不足(必要数は満たすが buffer 未達 = stock-only)。stock ON のときのみ。
  const totalStockShort = stockEnabled
    ? countableItems.filter(
        (item) =>
          deficiencies[item.id.toString()] === 0 &&
          stockDeficiencies[item.id.toString()] > 0,
      ).length
    : 0
  const totalMet = countableItems.filter(
    (item) =>
      (amounts[item.id.toString()] ?? 0) > 0 &&
      shortageDeficiencies[item.id.toString()] === 0,
  ).length

  if (!mounted) return null

  return (
    <>
      {isLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
        </div>
      )}
      <div className="c-page">
        <div className="c-page-inner">
          <PageHeader
            en="REQUIRED MATERIALS"
            title="アイテム必要数"
            aside={
              <div className="c-result-actions">
                {totalShort > 0 && (
                  <span
                    style={{
                      fontSize: 12,
                      color: 'var(--red)',
                      fontWeight: 600,
                      letterSpacing: '0.02em',
                    }}
                  >
                    不足 {totalShort}種
                  </span>
                )}
                {totalStockShort > 0 && (
                  <span
                    style={{
                      fontSize: 12,
                      color: 'var(--gold)',
                      fontWeight: 600,
                      letterSpacing: '0.02em',
                    }}
                  >
                    ストック不足 {totalStockShort}種
                  </span>
                )}
                {totalShort === 0 && totalStockShort === 0 && totalMet > 0 && (
                  <span
                    style={{ fontSize: 12, color: 'var(--green)', fontWeight: 600 }}
                  >
                    充足 {totalMet}種
                  </span>
                )}
                <div className="c-seg" role="group" aria-label="表示フィルタ">
                  <button
                    type="button"
                    className={`c-seg-btn${filterMode === 'all' ? ' active' : ''}`}
                    onClick={() => setFilterMode('all')}
                  >
                    全て
                  </button>
                  <button
                    type="button"
                    className={`c-seg-btn${filterMode === 'short' ? ' active' : ''}`}
                    onClick={() => setFilterMode('short')}
                  >
                    {stockEnabled ? '不足' : '不足のみ'}
                  </button>
                </div>
                <FarmingPurposeSelector compact />
                {purpose === 'all' && (
                  <span className="text-xs" style={{ color: 'var(--text3)' }}>
                    {t(
                      'common:farming-purpose-solver-fallback',
                      '周回計算は今の育成を使用',
                    )}
                  </span>
                )}
                <button
                  type="button"
                  className="c-back-btn"
                  onClick={() => setImportOpen(true)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <ImageUp size={14} />
                  スクショから取り込む
                </button>
                <button
                  type="button"
                  className="c-back-btn"
                  style={
                    stockEnabled
                      ? { color: 'var(--gold)', borderColor: 'var(--gold)' }
                      : undefined
                  }
                  onClick={() => setStockOpen(true)}
                >
                  ⚙ {t('common:inventory-baseline-settings', '在庫基準')}
                </button>
                <Dialog open={stockOpen} onOpenChange={setStockOpen}>
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>
                        {t(
                          'common:inventory-baseline-settings',
                          '在庫基準の設定',
                        )}
                      </DialogTitle>
                    </DialogHeader>
                    <StockTargetSettings />
                  </DialogContent>
                </Dialog>
                <PossessionImportDialog
                  open={importOpen}
                  onOpenChange={setImportOpen}
                  items={importItems}
                  possession={possession}
                  onConfirm={(updates) =>
                    setPossession((prev) => ({ ...prev, ...updates }))
                  }
                />
                <Link href="/material/class-score" className="c-back-btn">
                  {t('class-score-settings-link', 'クラススコア設定')}
                </Link>
                <Link href="/material" className="c-back-btn">
                  ← 設定に戻る
                </Link>
              </div>
            }
          />

          {required.stale && (
            <Alert>
              <AlertCircle />
              <AlertDescription>
                {t(
                  'required-materials-stale',
                  '素材データを取得できなかったため、必要数が古い可能性があります。時間をおいて開き直してください。',
                )}
              </AlertDescription>
            </Alert>
          )}

          {displayedItems.length === 0 ? (
            <div className="c-empty">
              <div className="c-empty-icon">◎</div>
              <div className="c-empty-msg">
                {filterMode === 'short'
                  ? '不足素材はありません'
                  : filterMode === 'stock'
                    ? 'ストック不足の素材はありません'
                    : 'サーヴァントを所持済みに設定してください'}
              </div>
            </div>
          ) : (
            <>
              {sections.map(({ key, label, color, items: sectionItems }) => {
                return (
                  <div key={key} className="c-mat-section">
                    <div className="c-mat-section-title" style={{ color }}>
                      <span
                        className="c-mat-section-line"
                        style={{ background: color }}
                      />
                      {label}
                      <span
                        className="c-mat-section-line"
                        style={{ background: color }}
                      />
                    </div>
                    <div className="c-mat-grid">
                      {sectionItems.map((item: EnrichedItem) => {
                        const id = item.id.toString()
                        const trainingRequired = Reflect.get(amounts, id) ?? 0
                        const bufferAmount = buffer(
                          toStockItemLike(item),
                          resolvedStockBuffer,
                        )
                        return (
                          <MatCard
                            key={item.id}
                            item={item}
                            required={
                              stockEnabled
                                ? Math.max(trainingRequired, bufferAmount)
                                : trainingRequired
                            }
                            trainingRequired={trainingRequired}
                            classScoreRequired={
                              Reflect.get(classScoreAmounts, id) ?? 0
                            }
                            owned={Reflect.get(possession, id)}
                            deficiency={
                              stockEnabled
                                ? (Reflect.get(stockDeficiencies, id) ?? 0)
                                : (Reflect.get(deficiencies, id) ?? 0)
                            }
                            rarityColor={bgColor(item.background)}
                            onChange={onChange}
                            stockEnabled={stockEnabled}
                            stockBufferAmount={bufferAmount}
                          />
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </>
          )}

          <div className="c-mat-section">
            <CollapsibleSection
              id="advisor"
              defaultOpen
              headerClassName="text-[var(--gold)]"
              title={t('advisor-section-heading', '配布・交換券アドバイザー')}
            >
              <MaterialSelectionAdvisor
                items={items}
                amounts={amounts}
                possession={possession}
              />
            </CollapsibleSection>
          </div>

          <div className="c-mat-section">
            <CollapsibleSection
              id="quest-selection"
              defaultOpen={false}
              headerClassName="text-[var(--gold)]"
              title={t('quest-selection-heading', '周回対象に含めるクエスト')}
            >
              <div className="c-card w-full p-5">
                <CheckboxTree
                  tree={questTree}
                  checked={checkedQuestTree}
                  onCheck={onCheckQuest}
                  expanded={expandedQuests}
                  onExpand={onExpandQuests}
                />
              </div>
            </CollapsibleSection>
          </div>

          <div className="c-mat-section">
            <CollapsibleSection
              id="storm-pod-budget"
              defaultOpen
              headerClassName="text-[var(--gold)]"
              title={t('farming:storm-pod-budget-section', 'ストーム・ポッドの上限')}
              badge={<StormPodBudgetStatusBadge maxPods={maxPods} />}
            >
              <StormPodBudgetControl maxPods={maxPods} onChange={setMaxPods} />
            </CollapsibleSection>
          </div>

          {needsItemTarget && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>
                {t(
                  'submit-need-item-target',
                  '集めたいアイテムの数を最低1つ入力してください。',
                )}
              </AlertDescription>
            </Alert>
          )}
          {needsQuestSelection && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>
                {t(
                  'submit-need-quest-selection',
                  '周回対象に含めるクエストを最低1つ選択してください。',
                )}
              </AlertDescription>
            </Alert>
          )}
        </div>

        <div className="c-farming-footer">
          <div className="flex items-center gap-6">
            <div className="c-summary-row">
              <div className="c-summary-item">
                <div
                  className={`c-summary-num${totalShort > 0 ? ' short' : ' ok'}`}
                >
                  {totalShort}
                </div>
                <div className="c-summary-label">不足種類</div>
              </div>
              <div className="c-summary-item">
                <div className="c-summary-num ok">{totalMet}</div>
                <div className="c-summary-label">充足種類</div>
              </div>
            </div>
            <button
              className="c-farming-btn"
              onClick={() => void goSolver()}
              disabled={
                isLoading ||
                needsItemTarget ||
                needsQuestSelection ||
                status === 'loading'
              }
            >
              <span className="c-farming-btn-en">SOLVE FARMING ROUTE</span>
              <span className="c-farming-btn-jp">周回数を求める</span>
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
