'use client'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { AlertCircle, Loader2 } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCheckboxTree } from '../../hooks/use-checkbox-tree'
import { useChecked } from '../../hooks/use-checked-from-quest-state'
import { useExcludedQuests } from '../../hooks/use-excluded-quests'
import { itemCountsOrEmpty, useLocalStorage } from '../../hooks/use-local-storage'
import { useQuestTree } from '../../hooks/use-quest-tree'
import { Item, Quest } from '../../interfaces/fgodrop'
import { Localized } from '../../lib/get-local-items'
import { hasSelectedQuests, hasSubmittableItems, submitSolve } from '../../lib/farming/submit-solve'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { safeGetItem, safeRemoveItem, safeSetItem } from '../../lib/storage/safe-storage'
import { groupBy } from '../../utils/group-by'
import { CheckboxTree } from '../common/checkbox-tree'
import { PageHeader } from '../common/page-header'
import { ItemFieldset } from './item-fieldset'
import { ResetAlertDialog } from './reset-alert-dialog'
import { StormPodBudgetFieldset } from './StormPodBudgetFieldset'
import { parseRecord } from '../../lib/cloud-sync/parse'
import { useStormPodBudget } from '../../hooks/use-storm-pod-budget'

export type FarmingIndexProps = {
  items: Localized<Item>[]
  quests: Quest[]
}

type InputState = {
  itemCounts: { [key: string]: string }
  checkedQuests: string[]
}
type QueryInputState = {
  items: string
  quests?: string
}

const inputToQuery = ({ itemCounts, checkedQuests }: InputState) => ({
  items: Object.entries(itemCounts)
    .filter(([, count]) => count != '')
    .map(([item, count]) => item + ':' + count)
    .join(','),
  quests: checkedQuests
    .reduce(
      (acc, cur) =>
        acc.includes(cur[0]) || acc.includes(cur.slice(0, 2))
          ? acc
          : [...acc, cur],
      [] as string[]
    )
    .join(','),
})

const migrateLocalInput = () => {
  const json = safeGetItem(STORAGE_KEYS.INPUT)
  if (json == null || json == 'undefined') {
    return
  }
  const input = parseRecord(json)
  // 読めない値は移せない。消すと手で直す余地もなくなるので残して終える
  if (input === null) return
  let allSucceeded = true
  for (const [key, value] of Object.entries(input)) {
    if (!safeSetItem(key, JSON.stringify(value)).ok) {
      allSucceeded = false
    }
  }
  if (allSucceeded) {
    safeRemoveItem(STORAGE_KEYS.INPUT)
  }
}
const hasItems = (arg: unknown): arg is { items: unknown } =>
  typeof arg == 'object' && arg != null && 'items' in arg

const isInputState = (arg: unknown): arg is QueryInputState =>
  hasItems(arg) && typeof arg.items == 'string'

export const Index = ({ items, quests }: FarmingIndexProps) => {
  useEffect(migrateLocalInput, [])
  const { t } = useTranslation('farming')
  const { tree } = useQuestTree(quests)
  const questIds = useMemo(() => quests.map(({ id }) => id), [quests])
  const initialItemCounts = useMemo(
    () => Object.fromEntries(items.map((item) => [item.id, ''])),
    [items]
  )
  const [itemCounts, setItemCounts] = useLocalStorage(
    STORAGE_KEYS.ITEMS,
    initialItemCounts,
    { onGet: itemCountsOrEmpty<string>, repairOnGet: true }
  )

  // 周回対象クエスト選択の永続化（旧 'quests' → 'excludedQuests' 移行 /
  // checked semantics への反転アダプタ / legacy 'quests' へのデュアルライト）
  // は共有フックへ抽出済み。
  const [checkedQuests, setCheckedQuests] = useExcludedQuests(questIds)
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isConfirming_, setIsConfirming_] = useState(false)
  const setIsConfirming = { on: () => setIsConfirming_(true), off: () => setIsConfirming_(false) }
  const isConfirming = isConfirming_
  const [isLoading_, setIsLoading_] = useState(false)
  const setIsLoading = { on: () => setIsLoading_(true), off: () => setIsLoading_(false) }
  const isLoading = isLoading_
  const [selected, setSelected] = useChecked(
    questIds,
    checkedQuests,
    setCheckedQuests
  )
  const { checked, onCheck, expanded, onExpand } = useCheckboxTree(
    tree,
    selected,
    setSelected
  )

  const { status } = useSession()
  const [defaultPublic, setDefaultPublic] = useLocalStorage<boolean>(
    STORAGE_KEYS.FARMING_RESULT_DEFAULT_PUBLIC,
    true,
    {
      onGet: (val: unknown) => (typeof val === 'boolean' ? val : true),
    }
  )
  const { maxPods, setMaxPods } = useStormPodBudget()

  useEffect(() => {
    if (!searchParams) return
    const query = Object.fromEntries(searchParams.entries())
    if (isInputState(query)) {
      setItemCounts(
        (itemCounts) =>
          Object.fromEntries(
            query.items
              .split(',')
              .map((itemCount) => itemCount.split(':', 2) as [string, string])
          ) ?? itemCounts
      )
      setCheckedQuests((checkedQuests) => {
        const { quests } = query
        if (quests == null) {
          return checkedQuests
        } else {
          return questIds.filter(
            (id) =>
              quests.includes(id[0]) ||
              quests.includes(id.slice(0, 2)) ||
              quests.includes(id)
          )
        }
      })
      router.replace('/farming')
    }
    // 取り込みは isInputState ガード＋直後の router.replace('/farming') で初回のみ実行。
    // searchParams が遅延設定されても取りこぼさないよう依存に含める(以降は空クエリで no-op)。
  }, [searchParams, router, questIds, setItemCounts, setCheckedQuests])

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      setIsLoading.on()
      try {
        const query = inputToQuery({ itemCounts, checkedQuests })
        const isPublic = status === 'authenticated' ? defaultPublic : true
        const params = new URLSearchParams({
          ...query,
          fields: 'id',
          isPublic: String(isPublic),
        })
        if (maxPods !== null) {
          params.set('maxPods', String(maxPods))
        }
        await submitSolve(params, router, status === 'authenticated')
      } catch (e) {
        console.error('[farming] solve submission failed:', e)
      } finally {
        setIsLoading.off()
      }
    },
    [checkedQuests, defaultPublic, itemCounts, maxPods, router, setIsLoading, status]
  )

  const onReset = useCallback(() => {
    setItemCounts(initialItemCounts)
    setCheckedQuests(questIds)
    setMaxPods(null)
  }, [initialItemCounts, questIds, setCheckedQuests, setItemCounts, setMaxPods])

  const handleItemChange = useCallback(
    (event: React.FormEvent<HTMLInputElement>) => {
      const { name, value } = event.currentTarget
      setItemCounts((itemCounts) => ({ ...itemCounts, [name]: value }))
    },
    [setItemCounts]
  )

  const itemsQuery = inputToQuery({ itemCounts, checkedQuests }).items

  const itemGroups = Object.entries(
    groupBy(items, ({ largeCategory }) => largeCategory)
  ).map(([largeCategory, items]): [string, [string, Localized<Item>[]][]] => [
    largeCategory,
     
    Object.entries(groupBy(items, ({ category }) => category)) as any,
  ])

  return (
    <>
      {isLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
        </div>
      )}
    <div className="c-page">
      <div className="c-page-inner">
        <PageHeader en="FARMING SOLVER" title={t('周回効率計算')} />

        <form onSubmit={handleSubmit}>
          <div className="flex flex-col gap-8 pb-28">
            <ItemFieldset
              itemGroups={itemGroups}
              inputItems={itemCounts}
              handleChange={handleItemChange}
            />
            {!hasSubmittableItems(itemsQuery) && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>
                  {t('集めたいアイテムの数を最低1つ入力してください。')}
                </AlertDescription>
              </Alert>
            )}
            <fieldset style={{ width: '100%' }}>
              <legend className="c-settings-section-label mb-4 flex">
                {t('周回対象に含めるクエスト')}
              </legend>
              <div className="c-card w-full p-5">
                <CheckboxTree
                  tree={tree}
                  checked={checked}
                  onCheck={onCheck}
                  expanded={expanded}
                  onExpand={onExpand}
                />
              </div>
            </fieldset>
            <StormPodBudgetFieldset maxPods={maxPods} onChange={setMaxPods} />
            <fieldset style={{ width: '100%' }}>
              <legend className="c-settings-section-label mb-4 flex">
                {t('farming-result-visibility-section', '計算結果の公開設定')}
              </legend>
              <div className="c-card w-full p-5 flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">
                    {t('farming-result-visibility-label', '結果を公開する')}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {status !== 'unauthenticated'
                      ? t(
                          'farming-result-visibility-desc-logged-in',
                          'オフにすると、あなた以外には結果が見えない非公開状態で保存されます。結果画面で後から切り替えることも可能です。'
                        )
                      : t(
                          'farming-result-visibility-desc-anonymous',
                          '※ログインしていない場合、結果は常に公開されます。非公開で保存するにはログインしてください。'
                        )}
                  </div>
                </div>
                <Switch
                  checked={status === 'unauthenticated' ? true : defaultPublic}
                  onCheckedChange={setDefaultPublic}
                  disabled={status !== 'authenticated'}
                  size="sm"
                  className="gold-switch"
                  aria-label={t('farming-result-visibility-label', '結果を公開する')}
                />
              </div>
            </fieldset>
            {!hasSelectedQuests(checkedQuests) && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>
                  {t('周回対象に含めるクエストを最低1つ選択してください。')}
                </AlertDescription>
              </Alert>
            )}

            <div className="c-farming-footer">
              <div className="flex gap-4">
                <Button
                  type="submit"
                  disabled={
                    isLoading ||
                    status === 'loading' ||
                    !hasSubmittableItems(itemsQuery) ||
                    !hasSelectedQuests(checkedQuests)
                  }
                  className="c-farming-btn"
                >
                  <span className="c-farming-btn-en">SOLVE FARMING</span>
                  <span className="c-farming-btn-jp">{t('周回数を求める')}</span>
                </Button>
                <Button
                  type="button"
                  onClick={setIsConfirming.on}
                  className="c-farming-btn-reset"
                >
                  {t('リセット')}
                </Button>
              </div>
            </div>

            <ResetAlertDialog
              isOpen={isConfirming}
              onClose={setIsConfirming.off}
              onReset={onReset}
            />
          </div>
        </form>
      </div>
    </div>
    </>
  )
}
