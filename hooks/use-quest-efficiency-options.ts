import { countsOrEmpty, itemCountsOrEmpty, useLocalStorage } from './use-local-storage'
import { useStockTarget } from './use-stock-target'
import { useRequiredMaterials } from './use-required-materials'
import type { EfficiencyDenominator } from '../lib/quest-efficiency'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'

export const useQuestEfficiencyOptions = () => {
  const [possession, setPossession] = useLocalStorage<Record<string, number | undefined>>(STORAGE_KEYS.POSSESSION, {}, { onGet: countsOrEmpty, repairOnGet: true })
  // 必要数は育成ぶんとクラススコアぶんの合算。保存は必要数のフックが行う。
  const { total: materialResult } = useRequiredMaterials()
  const [itemsRaw, setItemsRaw] = useLocalStorage<Record<string, string | number | undefined>>(STORAGE_KEYS.ITEMS, {}, { onGet: itemCountsOrEmpty, repairOnGet: true })
  const {
    purpose,
    setPurpose,
    stockEnabled,
    setStockEnabled,
    stockBuffer: resolvedStockBuffer,
  } = useStockTarget()
  const [includeSkillStones, setIncludeSkillStones] = useLocalStorage<boolean>(STORAGE_KEYS.QUEST_EFFICIENCY_INCLUDE_SKILL_STONES, true)
  const [includePieces, setIncludePieces] = useLocalStorage<boolean>(STORAGE_KEYS.QUEST_EFFICIENCY_INCLUDE_PIECES, true)
  const [denominator, setDenominator] = useLocalStorage<EfficiencyDenominator>(STORAGE_KEYS.QUEST_EFFICIENCY_DENOMINATOR, 'ap')
  const [includeQp, setIncludeQp] = useLocalStorage<boolean>(STORAGE_KEYS.QUEST_EFFICIENCY_INCLUDE_QP, false)
  const [includeBond, setIncludeBond] = useLocalStorage<boolean>(STORAGE_KEYS.QUEST_EFFICIENCY_INCLUDE_BOND, false)
  const [includeExp, setIncludeExp] = useLocalStorage<boolean>(STORAGE_KEYS.QUEST_EFFICIENCY_INCLUDE_EXP, false)
  const [showLowKanni, setShowLowKanni] = useLocalStorage<boolean>(STORAGE_KEYS.QUEST_EFFICIENCY_SHOW_LOW_KANNI, false)
  const [excludePodQuests, setExcludePodQuests] = useLocalStorage<boolean>(
    STORAGE_KEYS.QUEST_EFFICIENCY_EXCLUDE_POD_QUESTS,
    false,
    { onGet: (val: unknown) => (typeof val === 'boolean' ? val : false) },
  )

  return {
    possession,
    setPossession,
    materialResult,
    itemsRaw,
    setItemsRaw,
    purpose,
    setPurpose,
    stockEnabled,
    setStockEnabled,
    resolvedStockBuffer,
    includeSkillStones,
    setIncludeSkillStones,
    includePieces,
    setIncludePieces,
    denominator,
    setDenominator,
    includeQp,
    setIncludeQp,
    includeBond,
    setIncludeBond,
    includeExp,
    setIncludeExp,
    showLowKanni,
    setShowLowKanni,
    excludePodQuests,
    setExcludePodQuests,
  }
}
