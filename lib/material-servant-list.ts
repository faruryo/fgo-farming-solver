import { type ClassId } from '../constants/classes'
import type { ChaldeaState, ServantState } from '../hooks/create-chaldea-state'
import type { MaterialCatalogServant } from './material-catalog'
import type { NpTypeFilter, ServantFilter, ServantSortMode } from './material-view'
import { levelOf, type ServantLevel, type ServantLevelField } from './servant-levels'
import type { ServantNp, ServantNpData } from './servant-np/types'

export function isServantDone(
  st: ServantState | undefined,
  gtAsc: number,
  gtSkill: number,
  gtAppend: number,
): boolean {
  if (!st || st.disabled) return false
  if ((st.targets.ascension.ranges[0]?.start ?? 0) < gtAsc) return false
  if (!st.targets.skill.ranges.every((r) => r.start >= gtSkill)) return false
  for (let i = 0; i < 5; i++) {
    if ((st.targets.appendSkill.ranges.at(i)?.start ?? 0) < gtAppend) return false
  }
  return true
}

export type FilterServantParams = {
  selClass: ClassId
  selRarities: number[]
  activeEventBonusFilter: string
  eventBonusIds: Set<number> | undefined
  servantFilter: ServantFilter
  chaldeaState: ChaldeaState
  gtAsc: number
  gtSkill: number
  gtAppend: number
  levelById: Map<string, ServantLevel>
  npLv: number
  npType: NpTypeFilter
  /** 宝具のデータ。読めていない間は null で、宝具の種類では絞らない */
  npServants: ServantNpData['servants'] | null
}

function matchesClass(className: string, selClass: ClassId): boolean {
  if (selClass === 'all') return true
  // beastEresh starts with 'beast'; unBeastOlgaMarie contains 'Beast'
  const normalized = className.toLowerCase().includes('beast') ? 'beast' : className
  return selClass === normalized
}

const stateOf = (chaldeaState: ChaldeaState, id: number): ServantState | undefined =>
  Reflect.get(chaldeaState, String(id))

const isOwned = (st: ServantState | undefined): boolean => !(st?.disabled ?? true)

function matchesGrowth(s: MaterialCatalogServant, params: FilterServantParams): boolean {
  const st = stateOf(params.chaldeaState, s.id)
  const level = params.levelById.get(String(s.id))
  if (params.npLv !== 0 && !(isOwned(st) && level?.npLv === params.npLv)) return false
  switch (params.servantFilter) {
    case 'hide-unowned': return isOwned(st)
    case 'only-unowned': return !isOwned(st)
    case 'hide-done': return !isServantDone(st, params.gtAsc, params.gtSkill, params.gtAppend)
    case 'only-done': return isServantDone(st, params.gtAsc, params.gtSkill, params.gtAppend)
    case 'level-missing': return isOwned(st) && (level?.lv === undefined || level.npLv === undefined)
    default: return true
  }
}

function matchesNpType(id: number, { npType, npServants }: FilterServantParams): boolean {
  if (npType === 'all' || !npServants) return true
  const np = Reflect.get(npServants, String(id)) as ServantNp | undefined
  if (!np) return false
  if (npType === 'support') return np.attacks.length === 0
  const range = npType === 'aoe' ? 'all' : 'one'
  return np.attacks.some((a) => a.range === range)
}

export function matchesServantFilter(
  s: MaterialCatalogServant,
  params: FilterServantParams,
): boolean {
  if (!matchesClass(s.className, params.selClass)) return false
  if (params.selRarities.length > 0 && !params.selRarities.includes(Number(s.rarity))) return false
  if (params.activeEventBonusFilter && !params.eventBonusIds?.has(s.id)) return false
  return matchesGrowth(s, params) && matchesNpType(s.id, params)
}

const LEVEL_SORTS = new Map<ServantSortMode, { field: ServantLevelField; sign: 1 | -1 }>([
  ['np-lv-desc', { field: 'npLv', sign: -1 }],
  ['np-lv-asc', { field: 'npLv', sign: 1 }],
  ['lv-desc', { field: 'lv', sign: -1 }],
  ['lv-asc', { field: 'lv', sign: 1 }],
  ['fou-desc', { field: 'fouAtk', sign: -1 }],
  ['fou-asc', { field: 'fouAtk', sign: 1 }],
])

export function sortServants(
  filtered: MaterialCatalogServant[],
  sortMode: ServantSortMode,
  levelById: Map<string, ServantLevel>,
  chaldeaState: ChaldeaState,
): MaterialCatalogServant[] {
  if (sortMode === 'new') {
    return [...filtered].sort((a, b) => b.collectionNo - a.collectionNo)
  }
  if (sortMode === 'rarity-desc') {
    return [...filtered].sort((a, b) =>
      b.rarity !== a.rarity ? b.rarity - a.rarity : a.collectionNo - b.collectionNo,
    )
  }
  if (sortMode === 'rarity-asc') {
    return [...filtered].sort((a, b) =>
      a.rarity !== b.rarity ? a.rarity - b.rarity : a.collectionNo - b.collectionNo,
    )
  }
  const levelSort = LEVEL_SORTS.get(sortMode)
  if (!levelSort) return filtered

  // 未所持に残った保存値は比べない
  const valueOf = (s: MaterialCatalogServant) =>
    isOwned(stateOf(chaldeaState, s.id)) ? levelOf(levelById.get(String(s.id)) ?? {}, levelSort.field) : undefined
  return [...filtered].sort((a, b) => {
    const va = valueOf(a)
    const vb = valueOf(b)
    // 値の無い騎は昇順・降順のどちらでも後ろ
    if (va === undefined || vb === undefined) {
      return Number(va === undefined) - Number(vb === undefined) || a.collectionNo - b.collectionNo
    }
    return (va - vb) * levelSort.sign || b.rarity - a.rarity || a.collectionNo - b.collectionNo
  })
}
