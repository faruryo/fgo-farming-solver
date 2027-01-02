import { describe, expect, it } from 'vitest'
import { createServantState } from '../hooks/create-chaldea-state'
import type { ServantLevel } from './servant-levels'
import type { ServantNp, ServantNpData } from './servant-np/types'
import { makeMaterialCatalogServant } from '../components/material/test-fixtures'
import { matchesServantFilter, sortServants, type FilterServantParams } from './material-servant-list'

const svt = (id: number, rarity = 5) => makeMaterialCatalogServant({ id, collectionNo: id, rarity })
const owned = () => ({ ...createServantState(), disabled: false })
const ownedState = (...ids: number[]) => Object.fromEntries(ids.map((id) => [String(id), owned()]))
const levelMap = (levels: Record<number, ServantLevel>) => new Map(Object.entries(levels))

describe('sortServants - 保存値で並べる', () => {
  // 1: 値が小さい / 2・3: 同じ値で 3 のほうがレアリティが高い / 4: 未所持で値が残る / 5: 値なし / 6・7: 2 と同じ値・同じレアリティ
  const list = [svt(5), svt(7, 4), svt(4), svt(3), svt(2, 4), svt(1), svt(6, 4)]
  const state = { ...ownedState(1, 2, 3, 5, 6, 7), '4': createServantState() }
  const ids = (mode: Parameters<typeof sortServants>[1], field: keyof ServantLevel, low: number, high: number) => {
    const levels = levelMap({
      1: { [field]: low },
      2: { [field]: high },
      3: { [field]: high },
      4: { [field]: high },
      6: { [field]: high },
      7: { [field]: high },
    })
    return sortServants(list, mode, levels, state).map((s) => s.id)
  }

  it.each([
    ['np-lv-desc', 'npLv', 1, 5, [3, 2, 6, 7, 1, 4, 5]],
    ['np-lv-asc', 'npLv', 1, 5, [1, 3, 2, 6, 7, 4, 5]],
    ['lv-desc', 'lv', 1, 90, [3, 2, 6, 7, 1, 4, 5]],
    ['lv-asc', 'lv', 1, 90, [1, 3, 2, 6, 7, 4, 5]],
    ['fou-desc', 'fouAtk', 0, 2000, [3, 2, 6, 7, 1, 4, 5]],
    ['fou-asc', 'fouAtk', 0, 2000, [1, 3, 2, 6, 7, 4, 5]],
  ] as const)('%s: 値の順、同じ値はレアリティ→図鑑No.、未所持と値なしは後ろ（0 は値）', (mode, field, low, high, expected) => {
    expect(ids(mode, field, low, high)).toEqual(expected)
  })
})

describe('matchesServantFilter - 育成状態・宝具', () => {
  const np = (...ranges: ('all' | 'one')[]) => ({ attacks: ranges.map((range) => ({ range, power: [] })) }) as unknown as ServantNp
  const npServants: ServantNpData['servants'] = { '1': np('all'), '2': np('one'), '3': np('all', 'one'), '4': np() }
  const base: FilterServantParams = {
    selClass: 'all',
    selRarities: [],
    activeEventBonusFilter: '',
    eventBonusIds: undefined,
    servantFilter: 'all',
    chaldeaState: { ...ownedState(1, 2, 3, 4), '5': createServantState() },
    gtAsc: 4,
    gtSkill: 10,
    gtAppend: 10,
    levelById: levelMap({ 1: { lv: 90, npLv: 1 }, 2: { lv: 90 }, 3: { npLv: 5 }, 5: { lv: 90, npLv: 5 } }),
    npLv: 0,
    npType: 'all',
    npServants,
  }
  const matched = (patch: Partial<FilterServantParams>) =>
    [1, 2, 3, 4, 5].filter((id) => matchesServantFilter(svt(id), { ...base, ...patch }))

  it.each([
    ['未入力のみ: 所持で Lv か宝具Lv が欠けている騎', { servantFilter: 'level-missing' }, [2, 3, 4]],
    ['宝具Lv 5: 未所持に残った値は見ない', { npLv: 5 }, [3]],
    ['宝具Lv 1', { npLv: 1 }, [1]],
    ['全体宝具: 両方持つ騎も出る', { npType: 'aoe' }, [1, 3]],
    ['単体宝具: 両方持つ騎も出る', { npType: 'single' }, [2, 3]],
    ['補助宝具: データに無い騎は出さない', { npType: 'support' }, [4]],
    ['データを読む前は宝具の種類で絞らない', { npType: 'support', npServants: null }, [1, 2, 3, 4, 5]],
  ] as const)('%s', (_name, patch, expected) => {
    expect(matched(patch)).toEqual(expected)
  })

  it('宝具の種類は未所持の騎も対象', () => {
    expect(matched({ npType: 'aoe', npServants: { '5': np('all') } })).toEqual([5])
  })
})
