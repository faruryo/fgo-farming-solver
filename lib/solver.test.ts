import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  solve,
  solveBoth,
  computeEffectiveAp,
  filterActiveCampaigns,
  partitionRequestedItems,
  computeTieBreakEpsilon,
  roundLpQuests,
  pruneRedundantLaps,
  selectBestSingleItemLapQuest,
  selectBestSingleItemApQuest,
  reconcileBothResults,
  LP_EPSILON,
  MAX_ITEM_COUNT,
} from './solver'
import { Drops } from './get-drops'
import { Params, Result } from '../interfaces/api'
import { Campaign } from '../interfaces/fgodrop'

const loadMockDropsFixture = (): Drops => {
  const raw = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'mocks', 'all.json'), 'utf8')
  ) as Drops
  return {
    items: raw.items,
    quests: raw.quests,
    drop_rates: raw.drop_rates,
    campaigns: raw.campaigns ?? [],
  }
}

// Correctness at scale. The wall-clock assertions that used to live on the
// two large-input cases below were removed: they timed a single solve of a
// problem whose drop_rates are `Math.random()`-seeded, so the LP structure
// (and its cost) differed every run, and under the parallel suite they
// flaked at 520-717ms against a 500ms limit. Solver timing now lives in
// solver.perf.test.ts, which uses real data, medians, and an isolated run.
describe('Solver Correctness at scale', () => {
  const generateMockDrops = (): Drops => {
    const items = Array.from({ length: 200 }, (_, i) => ({
      id: `${6000 + i}`,
      name: `Material ${i}`,
      category: i < 50 ? 'bronze' : i < 100 ? 'silver' : i < 150 ? 'gold' : 'skill'
    }))

    const quests = Array.from({ length: 1000 }, (_, i) => ({
      id: `quest_${i}`,
      name: `Quest ${i}`,
      area: `Area ${Math.floor(i / 100)}`,
      section: 'Story',
      ap: 10 + (i % 31)
    }))

    const drop_rates = []
    for (let q = 0; q < 1000; q++) {
      const numDrops = 3 + (q % 6)
      for (let d = 0; d < numDrops; d++) {
        const itemIdx = (q + d * 13) % 200
        drop_rates.push({
          quest_id: `quest_${q}`,
          item_id: items[itemIdx].id,
          drop_rate: 0.05 + (Math.random() * 0.45),
        })
      }
    }

    return { items, quests, drop_rates } as unknown as Drops
  }

  const drops = generateMockDrops()
  const allQuestIds = drops.quests.map(q => q.id)

  it('should handle standard optimization for 1000 quests', () => {
    const params: Params = {
      objective: 'ap',
      items: { '6001': 10, '6050': 20, '6150': 5 },
      quests: allQuestIds,
    }

    const result = solve(drops, params)

    expect(result.quests.length).toBeGreaterThan(0)
  })

  it('should handle heavy stress test with 30 items requested simultaneously', () => {
    const targetItems: Record<string, number> = {}
    for (let i = 0; i < 30; i++) {
      targetItems[`${6000 + (i * 6) % 200}`] = 30
    }

    const params: Params = {
      objective: 'lap',
      items: targetItems,
      quests: allQuestIds,
    }

    const result = solve(drops, params)

    expect(result.quests.length).toBeGreaterThan(0)
  })

  it('should verify accuracy: total obtained >= requested', () => {
    const params: Params = {
      objective: 'ap',
      items: { '6010': 100, '6020': 50 },
      quests: allQuestIds,
    }

    const result = solve(drops, params)
    expect(result.quests.length).toBeGreaterThan(0)

    const item10 = result.items.find(i => i.id === '6010')
    expect(item10!.count).toBeGreaterThanOrEqual(100 - 1e-5)

    const item20 = result.items.find(i => i.id === '6020')
    expect(item20!.count).toBeGreaterThanOrEqual(50 - 1e-5)
  })

  it('should skip items with no drop data instead of returning infeasible', () => {
    const params: Params = {
      objective: 'ap',
      items: { '6001': 10, 'unknown_item': 99 },
      quests: allQuestIds,
    }

    const result = solve(drops, params)
    expect(result.quests.length).toBeGreaterThan(0)
    expect(result.skipped_items).toContain('unknown_item')
    expect(result.skipped_items).not.toContain('6001')
  })
})

describe('computeEffectiveAp', () => {
  const campaigns: Campaign[] = [
    { id: 1, calcType: 'multiplication', value: 500, validFrom: 0, validTo: 1, questIds: ['q1'] },
    { id: 2, calcType: 'fixedValue',     value: 0,   validFrom: 0, validTo: 1, questIds: ['q2'] },
    { id: 3, calcType: 'multiplication', value: 334, validFrom: 0, validTo: 1, questIds: ['q3'] },
    { id: 4, calcType: 'addition',       value: 5,   validFrom: 0, validTo: 1, questIds: ['q4'] },
  ]

  it('applies multiplication via value/1000', () => {
    expect(computeEffectiveAp(40, 'q1', campaigns)).toBe(20)  // 50%DOWN
    expect(computeEffectiveAp(30, 'q3', campaigns)).toBe(10)  // 66%DOWN → 30 × 0.334 ≈ 10
  })

  it('applies fixedValue as the AP', () => {
    expect(computeEffectiveAp(40, 'q2', campaigns)).toBe(0)
  })

  it('returns original AP when no campaign matches', () => {
    expect(computeEffectiveAp(40, 'qz', campaigns)).toBe(40)
  })

  it('ignores unsupported calcType (addition / none / unknown)', () => {
    expect(computeEffectiveAp(40, 'q4', campaigns)).toBe(40)
  })

  it('picks the smallest result when multiple campaigns overlap', () => {
    const overlapping: Campaign[] = [
      { id: 10, calcType: 'multiplication', value: 500, validFrom: 0, validTo: 1, questIds: ['x'] },
      { id: 11, calcType: 'multiplication', value: 250, validFrom: 0, validTo: 1, questIds: ['x'] },
    ]
    expect(computeEffectiveAp(40, 'x', overlapping)).toBe(10)  // ×0.25 wins
  })
})

describe('filterActiveCampaigns', () => {
  const campaigns: Campaign[] = [
    { id: 1, calcType: 'multiplication', value: 500, validFrom: 100, validTo: 200, questIds: [] },
    { id: 2, calcType: 'multiplication', value: 500, validFrom: 300, validTo: 400, questIds: [] },
  ]
  it('returns campaigns covering the timestamp', () => {
    expect(filterActiveCampaigns(campaigns, 150).map(c => c.id)).toEqual([1])
    expect(filterActiveCampaigns(campaigns, 350).map(c => c.id)).toEqual([2])
  })
  it('returns empty when no campaign is active', () => {
    expect(filterActiveCampaigns(campaigns, 250)).toEqual([])
  })
  it('treats boundaries as inclusive', () => {
    expect(filterActiveCampaigns(campaigns, 100)).toHaveLength(1)
    expect(filterActiveCampaigns(campaigns, 200)).toHaveLength(1)
  })
})

describe('solver applyCampaigns option', () => {
  const buildDrops = (): Drops => {
    const items = [
      { id: 'a', name: 'A', category: 'bronze' },
      { id: 'b', name: 'B', category: 'bronze' },
    ]
    const quests = [
      { id: 'cheap', section: 'Free', area: 'X', name: 'cheap quest', ap: 40 },
      { id: 'fancy', section: 'Free', area: 'X', name: 'fancy quest', ap: 50 },
    ]
    // cheap drops a@0.5 only. fancy drops a@0.4 and b@0.5.
    const drop_rates = [
      { quest_id: 'cheap', item_id: 'a', drop_rate: 0.5 },
      { quest_id: 'fancy', item_id: 'a', drop_rate: 0.4 },
      { quest_id: 'fancy', item_id: 'b', drop_rate: 0.5 },
    ]
    return { items, quests, drop_rates, campaigns: [] } as unknown as Drops
  }

  const baseParams: Params = {
    objective: 'ap',
    items: { a: 10, b: 5 },
    quests: ['cheap', 'fancy'],
  }

  it('falls back to nominal AP when options omitted (existing call sites unchanged)', () => {
    const drops = buildDrops()
    const r1 = solve(drops, baseParams)
    const r2 = solve(drops, baseParams, { applyCampaigns: false })
    expect(r1.total_ap).toBe(r2.total_ap)
    expect(r1.quests.find(q => q.id === 'cheap')?.ap).toBe(40)
    expect(r1.quests.find(q => q.id === 'fancy')?.ap).toBe(50)
  })

  it('returns identical result when applyCampaigns=true but no campaigns are active', () => {
    const drops = buildDrops()
    drops.campaigns = [
      // expired
      { id: 1, calcType: 'multiplication', value: 500, validFrom: 0, validTo: 1, questIds: ['cheap'] },
    ]
    const nominal = solve(drops, baseParams, { applyCampaigns: false })
    const effective = solve(drops, baseParams, { applyCampaigns: true, nowSec: 100 })
    expect(effective.total_ap).toBe(nominal.total_ap)
    expect(effective.quests.find(q => q.id === 'cheap')?.ap).toBe(40)
  })

  it('reduces displayed AP and total_ap when applyCampaigns=true with active multiplication campaign', () => {
    const drops = buildDrops()
    drops.campaigns = [
      { id: 1, calcType: 'multiplication', value: 500, validFrom: 0, validTo: 1000, questIds: ['cheap'] },
    ]
    const effective = solve(drops, baseParams, { applyCampaigns: true, nowSec: 500 })
    const cheap = effective.quests.find(q => q.id === 'cheap')
    expect(cheap?.ap).toBe(20)  // 40 × 0.5
    // fancy unaffected
    expect(effective.quests.find(q => q.id === 'fancy')?.ap).toBe(50)
  })

  it('applyCampaigns can change the optimal quest mix when AP objective is used', () => {
    const drops = buildDrops()
    // Make fancy drastically cheaper under campaign → it should now be preferred
    // for obtaining item a despite lower drop rate (because effective ap-per-drop wins)
    drops.campaigns = [
      { id: 1, calcType: 'fixedValue', value: 1, validFrom: 0, validTo: 1000, questIds: ['fancy'] },
    ]
    const apParams: Params = { ...baseParams, items: { a: 10 } }
    const nominal = solve(drops, apParams, { applyCampaigns: false })
    const effective = solve(drops, apParams, { applyCampaigns: true, nowSec: 500 })
    const nominalCheapLap = nominal.quests.find(q => q.id === 'cheap')?.lap ?? 0
    const effectiveFancyLap = effective.quests.find(q => q.id === 'fancy')?.lap ?? 0
    expect(nominalCheapLap).toBeGreaterThan(0)
    expect(effectiveFancyLap).toBeGreaterThan(0)
    expect(effective.total_ap).toBeLessThan(nominal.total_ap)
  })

  it('solveBoth threads options through to both objectives', () => {
    const drops = buildDrops()
    drops.campaigns = [
      { id: 1, calcType: 'multiplication', value: 500, validFrom: 0, validTo: 1000, questIds: ['cheap', 'fancy'] },
    ]
    const both = solveBoth(drops, baseParams, { applyCampaigns: true, nowSec: 500 })
    expect(both.ap.quests.find(q => q.id === 'cheap')?.ap).toBe(20)
    expect(both.lap.quests.find(q => q.id === 'fancy')?.ap).toBe(25)
  })
})

describe('solver equivalence and edge cases', () => {
  const mockDrops = loadMockDropsFixture()
  const allMockQuestIds = mockDrops.quests.map((q) => q.id)
  const uniqueMockItemIds = Array.from(
    new Set(mockDrops.drop_rates.map((dr) => dr.item_id))
  )

  it('matches baseline snapshots on mocks/all.json for solve and solveBoth', () => {
    const [id0, id1, id2] = uniqueMockItemIds
    const smallItems: Record<string, number> = { [id0]: 30, [id1]: 10, [id2]: 5 }
    const smallParams: Params = {
      objective: 'both',
      items: smallItems,
      quests: allMockQuestIds,
    }
    const smallBoth = solveBoth(mockDrops, smallParams)
    const smallAp = solve(mockDrops, { ...smallParams, objective: 'ap' })
    const smallLap = solve(mockDrops, { ...smallParams, objective: 'lap' })

    expect(smallBoth.ap).toEqual(smallAp)
    expect(smallBoth.lap).toEqual(smallLap)
    expect(smallBoth.ap.params.objective).toBe('ap')
    expect(smallBoth.lap.params.objective).toBe('lap')
    expect(smallBoth.ap.total_ap).toBe(1261)
    expect(smallBoth.ap.total_lap).toBe(60)
    expect(smallBoth.ap.quests).toHaveLength(5)
    expect(smallBoth.lap.total_ap).toBe(1520)
    expect(smallBoth.lap.total_lap).toBe(58)
    expect(smallBoth.lap.quests).toHaveLength(3)

    const xlItems = Object.fromEntries(
      uniqueMockItemIds.slice(0, 60).map((id) => [id, 50])
    )
    const xlParams: Params = {
      objective: 'both',
      items: xlItems,
      quests: allMockQuestIds,
    }
    const xlBoth = solveBoth(mockDrops, xlParams)
    expect(xlBoth.ap).toEqual(solve(mockDrops, { ...xlParams, objective: 'ap' }))
    expect(xlBoth.lap).toEqual(solve(mockDrops, { ...xlParams, objective: 'lap' }))
    expect(xlBoth.ap.total_ap).toBe(65684)
    expect(xlBoth.ap.total_lap).toBe(2207)
    expect(xlBoth.ap.quests).toHaveLength(28)
    expect(xlBoth.lap.total_ap).toBe(70128)
    expect(xlBoth.lap.total_lap).toBe(1891)
    expect(xlBoth.lap.quests).toHaveLength(18)
  })

  it('handles overlapping campaigns consistently with computeEffectiveAp', () => {
    const drops: Drops = {
      items: [{ id: 'i1', name: 'Item 1', category: 'bronze' }],
      quests: [
        { id: 'q1', section: 'Free', area: 'A', name: 'Quest 1', ap: 40 },
        { id: 'q2', section: 'Free', area: 'A', name: 'Quest 2', ap: 30 },
      ],
      drop_rates: [
        { quest_id: 'q1', item_id: 'i1', drop_rate: 1.0 },
        { quest_id: 'q2', item_id: 'i1', drop_rate: 0.5 },
      ],
      campaigns: [
        // Overlapping multiplication campaigns on q1: 50% (20 AP) and 25% (10 AP) -> min is 10 AP (not 40*0.5*0.25=5)
        { id: 1, calcType: 'multiplication', value: 500, validFrom: 0, validTo: 1000, questIds: ['q1'] },
        { id: 2, calcType: 'multiplication', value: 250, validFrom: 0, validTo: 1000, questIds: ['q1'] },
        // Unsupported calcType should be ignored
        { id: 3, calcType: 'addition', value: 1, validFrom: 0, validTo: 1000, questIds: ['q1'] },
      ],
    } as unknown as Drops

    const res = solve(
      drops,
      { objective: 'ap', items: { i1: 5 }, quests: ['q1', 'q2'] },
      { applyCampaigns: true, nowSec: 500 }
    )
    const expectedAp = computeEffectiveAp(40, 'q1', drops.campaigns)
    expect(expectedAp).toBe(10)
    expect(res.quests).toHaveLength(1)
    expect(res.quests[0].id).toBe('q1')
    expect(res.quests[0].ap).toBe(expectedAp)
    expect(res.total_ap).toBe(50)
  })

  it('skips items whose quests are excluded and returns empty quests/items when all requested items are skipped', () => {
    const firstItemId = uniqueMockItemIds[0]
    const result = solve(mockDrops, {
      objective: 'ap',
      items: { [firstItemId]: 10 },
      quests: [],
    })
    expect(result.quests).toEqual([])
    expect(result.items).toEqual([])
    expect(result.drop_rates).toEqual([])
    expect(result.total_lap).toBe(0)
    expect(result.total_ap).toBe(0)
    expect(result.skipped_items).toEqual([firstItemId])
  })

  it('solves remaining items and omits skipped items from result.items when one requested item only drops in excluded quests', () => {
    const drops: Drops = {
      items: [
        { id: 'bone', name: '凶骨', category: 'bronze' },
        { id: 'sun_hide', name: '太陽皮', category: 'gold' },
      ],
      quests: [
        { id: 'q_fuyuki', section: '1部', area: '冬木', name: '未確認座標X-C', ap: 4 },
        { id: 'q_lb7', section: '2部', area: 'ナウイ・ミクトラン', name: '太陽皮クエスト', ap: 21 },
      ],
      drop_rates: [
        { quest_id: 'q_fuyuki', item_id: 'bone', drop_rate: 0.5 },
        { quest_id: 'q_lb7', item_id: 'sun_hide', drop_rate: 0.3 },
      ],
      campaigns: [],
    } as unknown as Drops

    const result = solve(drops, {
      objective: 'ap',
      items: { bone: 10, sun_hide: 5 },
      quests: ['q_fuyuki'],
    })

    expect(result.quests).toHaveLength(1)
    expect(result.quests[0].id).toBe('q_fuyuki')
    expect(result.quests[0].lap).toBe(20)
    expect(result.skipped_items).toEqual(['sun_hide'])
    expect(result.items.map((i) => i.id)).toEqual(['bone'])
    expect(result.items[0].count).toBeGreaterThanOrEqual(10)
  })

  it('treats drop_rate === 0 on selected quests as non-droppable and skips the item', () => {
    const drops: Drops = {
      items: [
        { id: 'bone', name: '凶骨', category: 'bronze' },
        { id: 'zero_item', name: 'ゼロ素材', category: 'silver' },
      ],
      quests: [
        { id: 'q1', section: '1部', area: '冬木', name: 'クエスト1', ap: 10 },
      ],
      drop_rates: [
        { quest_id: 'q1', item_id: 'bone', drop_rate: 0.5 },
        { quest_id: 'q1', item_id: 'zero_item', drop_rate: 0 },
      ],
      campaigns: [],
    } as unknown as Drops

    const result = solve(drops, {
      objective: 'ap',
      items: { bone: 5, zero_item: 3 },
      quests: ['q1'],
    })

    expect(result.quests).toHaveLength(1)
    expect(result.skipped_items).toEqual(['zero_item'])
    expect(result.items.map((i) => i.id)).toEqual(['bone'])
  })

  it('returns empty quests and items with all requested IDs in skipped_items when no selected quest has drop_rate > 0', () => {
    const drops: Drops = {
      items: [
        { id: 'item_a', name: '素材A', category: 'bronze' },
        { id: 'item_b', name: '素材B', category: 'silver' },
      ],
      quests: [
        { id: 'q_selected', section: '1部', area: '冬木', name: '選択クエスト', ap: 10 },
        { id: 'q_excluded', section: '2部', area: '別エリア', name: '除外クエスト', ap: 20 },
      ],
      drop_rates: [
        { quest_id: 'q_selected', item_id: 'item_a', drop_rate: 0 },
        { quest_id: 'q_excluded', item_id: 'item_a', drop_rate: 0.5 },
        { quest_id: 'q_excluded', item_id: 'item_b', drop_rate: 0.4 },
      ],
      campaigns: [],
    } as unknown as Drops

    const both = solveBoth(drops, {
      objective: 'both',
      items: { item_a: 5, item_b: 10 },
      quests: ['q_selected'],
    })

    for (const res of [both.ap, both.lap]) {
      expect(res.quests).toEqual([])
      expect(res.items).toEqual([])
      expect(res.drop_rates).toEqual([])
      expect(res.total_lap).toBe(0)
      expect(res.total_ap).toBe(0)
      expect(res.skipped_items).toEqual(['item_a', 'item_b'])
    }
  })

  it('partitionRequestedItems scopes droppable items to availableQuests with positive drop_rate', () => {
    const q1 = { id: 'q1', section: '1部', area: 'A', name: 'Q1', ap: 10 }
    const dropRatesByQuest = new Map([
      [
        'q1',
        [
          { quest_id: 'q1', item_id: 'ok', drop_rate: 0.2 },
          { quest_id: 'q1', item_id: 'zero', drop_rate: 0 },
        ],
      ],
      ['q2', [{ quest_id: 'q2', item_id: 'excluded_only', drop_rate: 0.8 }]],
    ])

    const { constraints, skippedItems } = partitionRequestedItems(
      { ok: 5, zero: 3, excluded_only: 2, ignored_zero_target: 0 },
      [q1],
      dropRatesByQuest
    )

    expect(Array.from(constraints.entries())).toEqual([['ok', 5]])
    expect(skippedItems).toEqual(['zero', 'excluded_only'])
  })

  it('returns feasible empty results for empty constraints, zero counts, or all-skipped items', () => {
    const emptyRes = solve(mockDrops, {
      objective: 'ap',
      items: {},
      quests: allMockQuestIds,
    })
    expect(emptyRes.quests).toEqual([])
    expect(emptyRes.items).toEqual([])
    expect(emptyRes.drop_rates).toEqual([])
    expect(emptyRes.total_lap).toBe(0)
    expect(emptyRes.total_ap).toBe(0)
    expect(emptyRes.skipped_items).toEqual([])

    const zeroRes = solve(mockDrops, {
      objective: 'ap',
      items: { [uniqueMockItemIds[0]]: 0 },
      quests: allMockQuestIds,
    })
    expect(zeroRes.quests).toEqual([])
    expect(zeroRes.total_lap).toBe(0)
    expect(zeroRes.skipped_items).toEqual([])

    const skippedRes = solve(mockDrops, {
      objective: 'ap',
      items: { nonexistent_item: 5 },
      quests: allMockQuestIds,
    })
    expect(skippedRes.quests).toEqual([])
    expect(skippedRes.total_lap).toBe(0)
    expect(skippedRes.skipped_items).toEqual(['nonexistent_item'])
  })

  it('aggregates duplicate (quest_id, item_id) drop_rates consistently across LP, item counts, and result.drop_rates', () => {
    const drops: Drops = {
      items: [
        { id: 'i1', name: 'Item 1', category: 'bronze' },
        { id: 'i2', name: 'Item 2', category: 'bronze' },
      ],
      quests: [
        { id: 'q1', section: 'Free', area: 'A', name: 'Quest 1', ap: 20 },
      ],
      drop_rates: [
        { quest_id: 'q1', item_id: 'i1', drop_rate: 0.5 },
        { quest_id: 'q1', item_id: 'i2', drop_rate: 0.25 },
        // Duplicate (q1, i1) entry sums with the first entry: 0.5 + 1.0 = 1.5
        { quest_id: 'q1', item_id: 'i1', drop_rate: 1.0 },
      ],
      campaigns: [],
    } as unknown as Drops

    const originalDropRates = drops.drop_rates.map((dr) => ({ ...dr }))

    const res = solve(drops, {
      objective: 'ap',
      items: { i1: 10, i2: 1 },
      quests: ['q1'],
    })
    expect(res.quests).toHaveLength(1)
    // ceil(10 / 1.5) = 7 laps
    expect(res.quests[0].lap).toBe(7)
    // 1.5 * 7 = 10.5 -> Math.round = 11 (>= 10 requested)
    expect(res.items.find((i) => i.id === 'i1')?.count).toBe(11)
    // 0.25 * 7 = 1.75 -> Math.round = 2
    expect(res.items.find((i) => i.id === 'i2')?.count).toBe(2)
    // Aggregated in deterministic first-seen order
    expect(res.drop_rates.map((dr) => [dr.item_id, dr.drop_rate])).toEqual([
      ['i1', 1.5],
      ['i2', 0.25],
    ])
    // Does not mutate caller's drop_rates
    expect(drops.drop_rates).toEqual(originalDropRates)
  })

  it('preserves floating-point precision when summing duplicate rows and ignores non-positive drop_rates', () => {
    const drops: Drops = {
      items: [
        { id: 'i1', name: 'Item 1', category: 'bronze' },
        { id: 'i_zero', name: 'Zero Item', category: 'bronze' },
        { id: 'i_neg', name: 'Neg Item', category: 'bronze' },
      ],
      quests: [
        { id: 'q1', section: 'Free', area: 'A', name: 'Quest 1', ap: 40 },
      ],
      drop_rates: [
        { quest_id: 'q1', item_id: 'i1', drop_rate: 29.9992 },
        { quest_id: 'q1', item_id: 'i1', drop_rate: 0 },
        { quest_id: 'q1', item_id: 'i1', drop_rate: -5 },
        { quest_id: 'q1', item_id: 'i1', drop_rate: 32 },
        { quest_id: 'q1', item_id: 'i_zero', drop_rate: 0 },
        { quest_id: 'q1', item_id: 'i_neg', drop_rate: -2 },
      ],
      campaigns: [],
    } as unknown as Drops

    const both = solveBoth(drops, {
      objective: 'both',
      items: { i1: 600, i_zero: 10, i_neg: 5 },
      quests: ['q1'],
    })

    for (const res of [both.ap, both.lap]) {
      expect(res.skipped_items).toEqual(['i_zero', 'i_neg'])
      expect(res.quests).toHaveLength(1)
      expect(res.quests[0].lap).toBe(10)
      expect(res.items.find((i) => i.id === 'i1')?.count).toBe(Math.round((29.9992 + 32) * 10))
      expect(res.drop_rates).toHaveLength(1)
      expect(res.drop_rates[0].drop_rate).toBeCloseTo(29.9992 + 32, 10)
    }
  })

  it('isolates skipped_items arrays between ap and lap results in solveBoth', () => {
    const both = solveBoth(mockDrops, {
      objective: 'both',
      items: { [uniqueMockItemIds[0]]: 10, unknown_item: 5 },
      quests: allMockQuestIds,
    })
    expect(both.ap.skipped_items).toEqual(['unknown_item'])
    expect(both.lap.skipped_items).toEqual(['unknown_item'])
    expect(both.ap.skipped_items).not.toBe(both.lap.skipped_items)
  })
})

describe('tie-breaking, greedy lap pruning, and cross-mode reconciliation', () => {
  describe('computeTieBreakEpsilon', () => {
    it('scales conservatively for high-AP quests in lap mode and stays positive', () => {
      const quests = [
        { id: 'q1', ap: 20 },
        { id: 'q2', ap: 40 },
      ]
      const effAp = new Map([
        ['q1', 20],
        ['q2', 40],
      ])
      const epsNormal = computeTieBreakEpsilon('lap', quests, effAp)
      expect(epsNormal).toBeGreaterThan(1e-8)
      expect(epsNormal * 40).toBeLessThanOrEqual(1e-4)

      const hugeAp = new Map([
        ['q1', 20],
        ['q2', 10000],
      ])
      const epsHuge = computeTieBreakEpsilon('lap', quests, hugeAp)
      expect(epsHuge).toBeGreaterThan(0)
      expect(epsHuge * 10000).toBeLessThanOrEqual(1e-4 + 1e-12)
    })

    it('handles zero-AP quests cleanly in ap mode', () => {
      const quests = [{ id: 'q0', ap: 0 }]
      const effAp = new Map([['q0', 0]])
      const eps = computeTieBreakEpsilon('ap', quests, effAp)
      expect(eps).toBeGreaterThan(1e-8)
      expect(eps).toBeLessThanOrEqual(1e-6)
    })
  })

  describe('lexicographic tie-breaking in solve', () => {
    it('picks lower-AP quest in lap mode when drop rates are equal', () => {
      const drops: Drops = {
        items: [{ id: 'i1', name: 'Item 1', category: 'bronze' }],
        quests: [
          // Higher-AP quest listed first to ensure selection is not order-dependent
          { id: 'q_expensive', section: 'Free', area: 'A', name: 'Expensive', ap: 40 },
          { id: 'q_cheap', section: 'Free', area: 'A', name: 'Cheap', ap: 10 },
        ],
        drop_rates: [
          { quest_id: 'q_expensive', item_id: 'i1', drop_rate: 0.5 },
          { quest_id: 'q_cheap', item_id: 'i1', drop_rate: 0.5 },
        ],
        campaigns: [],
      } as unknown as Drops

      const res = solve(drops, {
        objective: 'lap',
        items: { i1: 10 },
        quests: ['q_expensive', 'q_cheap'],
      })
      expect(res.total_lap).toBe(20)
      expect(res.total_ap).toBe(200)
      expect(res.quests.map((q) => q.id)).toEqual(['q_cheap'])
    })

    it('picks lower-AP quest in single-item lap mode when different drop rates ceil to the same lap count', () => {
      const drops: Drops = {
        items: [{ id: 'i1', name: 'Item 1', category: 'bronze' }],
        quests: [
          { id: 'q_high_rate_high_ap', section: 'Free', area: 'A', name: 'High AP', ap: 40 },
          { id: 'q_mid_rate_low_ap', section: 'Free', area: 'A', name: 'Low AP', ap: 10 },
        ],
        drop_rates: [
          { quest_id: 'q_high_rate_high_ap', item_id: 'i1', drop_rate: 1.83 },
          { quest_id: 'q_mid_rate_low_ap', item_id: 'i1', drop_rate: 1.19 },
        ],
        campaigns: [],
      } as unknown as Drops

      const res = solve(drops, {
        objective: 'lap',
        items: { i1: 1 },
        quests: ['q_high_rate_high_ap', 'q_mid_rate_low_ap'],
      })
      expect(res.total_lap).toBe(1)
      expect(res.total_ap).toBe(10)
      expect(res.quests.map((q) => q.id)).toEqual(['q_mid_rate_low_ap'])
    })

    it('picks fewer-lap quest in ap mode when AP-per-drop is identical', () => {
      const drops: Drops = {
        items: [{ id: 'i1', name: 'Item 1', category: 'bronze' }],
        quests: [
          // Both have 40 AP/item; q_fewer_laps requires half the runs
          { id: 'q_more_laps', section: 'Free', area: 'A', name: 'More Laps', ap: 20 },
          { id: 'q_fewer_laps', section: 'Free', area: 'A', name: 'Fewer Laps', ap: 40 },
        ],
        drop_rates: [
          { quest_id: 'q_more_laps', item_id: 'i1', drop_rate: 0.5 },
          { quest_id: 'q_fewer_laps', item_id: 'i1', drop_rate: 1.0 },
        ],
        campaigns: [],
      } as unknown as Drops

      const res = solve(drops, {
        objective: 'ap',
        items: { i1: 10 },
        quests: ['q_more_laps', 'q_fewer_laps'],
      })
      expect(res.total_ap).toBe(400)
      expect(res.total_lap).toBe(10)
      expect(res.quests.map((q) => q.id)).toEqual(['q_fewer_laps'])
    })

    it('never allows tie-breaking to override a strictly better primary objective', () => {
      const drops: Drops = {
        items: [{ id: 'i1', name: 'Item 1', category: 'bronze' }],
        quests: [
          // Slightly fewer laps (10 vs 11) even though much higher AP
          { id: 'q_fast', section: 'Free', area: 'A', name: 'Fast', ap: 100 },
          { id: 'q_cheap', section: 'Free', area: 'A', name: 'Cheap', ap: 1 },
        ],
        drop_rates: [
          { quest_id: 'q_fast', item_id: 'i1', drop_rate: 1.0 },
          { quest_id: 'q_cheap', item_id: 'i1', drop_rate: 0.91 },
        ],
        campaigns: [],
      } as unknown as Drops

      const lapRes = solve(drops, {
        objective: 'lap',
        items: { i1: 10 },
        quests: ['q_fast', 'q_cheap'],
      })
      expect(lapRes.total_lap).toBe(10)
      expect(lapRes.quests.map((q) => q.id)).toEqual(['q_fast'])
    })
  })

  describe('pruneRedundantLaps and floating-point noise filtering', () => {
    it('roundLpQuests ignores variables at or below LP_EPSILON before applying Math.ceil', () => {
      const quests = [
        { id: 'q_zero', section: 'S', area: 'A', name: 'Zero', ap: 20 },
        { id: 'q_dust', section: 'S', area: 'A', name: 'Dust', ap: 20 },
        { id: 'q_boundary', section: 'S', area: 'A', name: 'Boundary', ap: 20 },
        { id: 'q_above', section: 'S', area: 'A', name: 'Above', ap: 20 },
        { id: 'q_frac', section: 'S', area: 'A', name: 'Frac', ap: 30 },
      ]
      const effAp = new Map(quests.map((q) => [q.id, q.ap]))
      const rounded = roundLpQuests(
        quests,
        {
          q_zero: 0,
          q_dust: 1e-12,
          q_boundary: LP_EPSILON,
          q_above: LP_EPSILON * 10,
          q_frac: 2.3,
        },
        effAp
      )
      expect(rounded.map((q) => [q.id, q.lap])).toEqual([
        ['q_above', 1],
        ['q_frac', 3],
      ])
    })

    it('prunes highest-AP quests first and breaks AP ties deterministically by ascending quest ID', () => {
      const quests: Result['quests'] = [
        { id: 'q_low', section: 'S', area: 'A', name: 'Low', ap: 10, lap: 2 },
        { id: 'q_mid_b', section: 'S', area: 'A', name: 'Mid B', ap: 20, lap: 2 },
        { id: 'q_mid_a', section: 'S', area: 'A', name: 'Mid A', ap: 20, lap: 2 },
        { id: 'q_high', section: 'S', area: 'A', name: 'High', ap: 40, lap: 2 },
      ]
      const originalSnapshot = quests.map((q) => ({ ...q }))
      const dropRatesByQuest = new Map([
        ['q_low', [{ quest_id: 'q_low', item_id: 'i1', drop_rate: 1.0 }]],
        ['q_mid_b', [{ quest_id: 'q_mid_b', item_id: 'i1', drop_rate: 1.0 }]],
        ['q_mid_a', [{ quest_id: 'q_mid_a', item_id: 'i1', drop_rate: 1.0 }]],
        ['q_high', [{ quest_id: 'q_high', item_id: 'i1', drop_rate: 1.0 }]],
      ])
      // Initial total = 8, target = 3 -> 5 redundant laps to remove:
      // 1) q_high (40 AP): 2 -> 0 (dropped)
      // 2) q_mid_a (20 AP, 'q_mid_a' < 'q_mid_b'): 2 -> 0 (dropped)
      // 3) q_mid_b (20 AP): 2 -> 1
      // 4) q_low (10 AP): stays 2
      const pruned = pruneRedundantLaps(quests, new Map([['i1', 3]]), dropRatesByQuest)

      expect(pruned.map((q) => [q.id, q.lap])).toEqual([
        ['q_low', 2],
        ['q_mid_b', 1],
      ])
      // Does not mutate caller's input
      expect(quests).toEqual(originalSnapshot)
    })

    it('prioritizes pod-consuming quests over higher-AP non-pod quests when prioritizePodQuests is true', () => {
      const quests: Result['quests'] = [
        { id: 'free_high', section: 'Free', area: '冬木', name: 'Free High', ap: 60, lap: 2 },
        { id: 'pod_free', section: 'Ordeal', area: 'オーディール・コール', name: 'Pod Free', ap: 50, lap: 2 },
        { id: 'pod_b', section: 'Ordeal', area: 'オーディール・コール', name: 'Pod B', ap: 40, lap: 2 },
        { id: 'pod_a', section: 'Ordeal', area: 'オーディール・コール', name: 'Pod A', ap: 40, lap: 2 },
      ]
      const dropRatesByQuest = new Map(
        quests.map((q) => [q.id, [{ quest_id: q.id, item_id: 'i1', drop_rate: 1.0 }]])
      )

      // Initial total = 8, target = 3 -> 5 redundant laps to remove.
      // With prioritizePodQuests=true and pod_free exempted:
      // 1) pod_a (pod=1, 40 AP, 'pod_a' < 'pod_b'): 2 -> 0
      // 2) pod_b (pod=1, 40 AP): 2 -> 0
      // 3) free_high (pod=0, 60 AP): 2 -> 1
      // 4) pod_free (pod=0, 50 AP): stays 2
      const prunedPodFirst = pruneRedundantLaps(
        quests,
        new Map([['i1', 3]]),
        dropRatesByQuest,
        'ap',
        { prioritizePodQuests: true, podFreeQuestIds: new Set(['pod_free']) }
      )
      expect(prunedPodFirst.map((q) => [q.id, q.lap])).toEqual([
        ['free_high', 1],
        ['pod_free', 2],
      ])

      // Without prioritizePodQuests, existing AP-descending order is preserved:
      // free_high (60): 2->0, pod_free (50): 2->0, pod_a (40): 2->1, pod_b (40): stays 2
      const prunedDefault = pruneRedundantLaps(quests, new Map([['i1', 3]]), dropRatesByQuest)
      expect(prunedDefault.map((q) => [q.id, q.lap])).toEqual([
        ['pod_b', 2],
        ['pod_a', 1],
      ])
    })

    it('drops zero-lap quests and recalculates items, drop_rates, total_lap, and total_ap in solve', () => {
      // Construct a 2-item LP where continuous solution uses fractional laps of 2 quests,
      // and after Math.ceil one quest becomes completely redundant (0 laps after pruning).
      const drops: Drops = {
        items: [
          { id: 'a', name: 'A', category: 'bronze' },
          { id: 'b', name: 'B', category: 'bronze' },
        ],
        quests: [
          { id: 'q_both', section: 'Free', area: 'X', name: 'Both', ap: 10 },
          { id: 'q_b_only', section: 'Free', area: 'X', name: 'B Only', ap: 20 },
        ],
        drop_rates: [
          { quest_id: 'q_both', item_id: 'a', drop_rate: 0.6 },
          { quest_id: 'q_both', item_id: 'b', drop_rate: 0.6 },
          { quest_id: 'q_b_only', item_id: 'b', drop_rate: 1.0 },
        ],
        campaigns: [],
      } as unknown as Drops

      // Continuous LP for a >= 1, b >= 1.1:
      // q_both = 1 / 0.6 = 1.6667 (gives a=1, b=1), q_b_only = 0.1 (gives b=0.1)
      // After Math.ceil: q_both = 2 (gives a=1.2, b=1.2 >= 1.1!), q_b_only = 1 (redundant!)
      // Pruning drops q_b_only (lap 1 -> 0) because q_both=2 already covers both a and b.
      const res = solve(drops, {
        objective: 'ap',
        items: { a: 1, b: 1.1 },
        quests: ['q_both', 'q_b_only'],
      })

      expect(res.quests.map((q) => [q.id, q.lap])).toEqual([['q_both', 2]])
      expect(res.total_lap).toBe(2)
      expect(res.total_ap).toBe(20)
      expect(res.drop_rates.every((dr) => dr.quest_id === 'q_both')).toBe(true)
      expect(res.items.find((i) => i.id === 'a')?.count).toBe(Math.round(0.6 * 2))
      expect(res.items.find((i) => i.id === 'b')?.count).toBe(Math.round(0.6 * 2))
    })

    it('handles LP floating-point dust near exact integer boundaries without adding an extra lap', () => {
      // 3 * (1/3) = 1.0, but in IEEE-754 0.3 * 10 = 3 and 0.1 + 0.2 = 0.30000000000000004.
      // Target 0.9 with drop_rate 0.3 gives continuous 3.0000000000000004 -> ceil would be 4 without pruning.
      const drops: Drops = {
        items: [{ id: 'i1', name: 'Item 1', category: 'bronze' }],
        quests: [{ id: 'q1', section: 'Free', area: 'A', name: 'Q1', ap: 20 }],
        drop_rates: [{ quest_id: 'q1', item_id: 'i1', drop_rate: 0.3 }],
        campaigns: [],
      } as unknown as Drops

      const res = solve(drops, {
        objective: 'ap',
        items: { i1: 0.9 },
        quests: ['q1'],
      })
      expect(res.total_lap).toBe(3)
      expect(res.total_ap).toBe(60)
    })

    it('selectBestSingleItemLapQuest breaks ties by lowest AP, then highest rate, then ascending ID', () => {
      const relevantQuests = [
        { id: 'q_b', section: 'S', area: 'A', name: 'B', ap: 20 },
        { id: 'q_a', section: 'S', area: 'A', name: 'A', ap: 20 },
        { id: 'q_high_rate', section: 'S', area: 'A', name: 'HighRate', ap: 20 },
      ]
      const effAp = new Map([
        ['q_b', 20],
        ['q_a', 20],
        ['q_high_rate', 20],
      ])
      const dropRates = new Map([
        ['q_b', [{ quest_id: 'q_b', item_id: 'i1', drop_rate: 1.2 }]],
        ['q_a', [{ quest_id: 'q_a', item_id: 'i1', drop_rate: 1.2 }]],
        ['q_high_rate', [{ quest_id: 'q_high_rate', item_id: 'i1', drop_rate: 1.5 }]],
      ])

      const best = selectBestSingleItemLapQuest('i1', 1, 1, relevantQuests, effAp, dropRates)
      expect(best?.id).toBe('q_high_rate')

      // Equal AP and equal drop rate -> ascending quest ID ('q_a' < 'q_b')
      const bestTie = selectBestSingleItemLapQuest(
        'i1',
        1,
        1,
        relevantQuests.slice(0, 2),
        effAp,
        dropRates
      )
      expect(bestTie?.id).toBe('q_a')
    })

    it('pruneRedundantLaps in lap mode maximizes lap reduction with highest AP and ascending ID as tie-breakers', () => {
      const quests: Result['quests'] = [
        { id: 'q_high', section: 'S', area: 'A', name: 'High', ap: 40, lap: 2 },
        { id: 'q_low', section: 'S', area: 'A', name: 'Low', ap: 20, lap: 3 },
      ]
      const dropRatesByQuest = new Map([
        ['q_high', [{ quest_id: 'q_high', item_id: 'i1', drop_rate: 1.0 }]],
        ['q_low', [{ quest_id: 'q_low', item_id: 'i1', drop_rate: 0.5 }]],
      ])
      // Initial total = 3.5, target = 2.0 (excess 1.5).
      // AP mode removes 1 lap of q_high (40 AP) + 1 lap of q_low (20 AP) -> 3 laps remaining.
      const prunedAp = pruneRedundantLaps(quests, new Map([['i1', 2.0]]), dropRatesByQuest, 'ap')
      expect(prunedAp.reduce((acc, q) => acc + q.lap, 0)).toBe(3)

      // Lap mode removes all 3 laps of q_low (3 * 0.5 = 1.5) -> 2 laps remaining.
      const prunedLap = pruneRedundantLaps(quests, new Map([['i1', 2.0]]), dropRatesByQuest, 'lap')
      expect(prunedLap.map((q) => [q.id, q.lap])).toEqual([['q_high', 2]])
      expect(prunedLap.reduce((acc, q) => acc + q.lap, 0)).toBe(2)
    })

    it('selectBestSingleItemApQuest selects lowest integer total AP and breaks ties by lap, drop rate, and ascending ID', () => {
      const relevantQuests = [
        { id: 'q_high_ap', section: 'S', area: 'A', name: 'HighAP', ap: 40 },
        { id: 'q_low_ap_b', section: 'S', area: 'A', name: 'LowAPB', ap: 10 },
        { id: 'q_low_ap_a', section: 'S', area: 'A', name: 'LowAPA', ap: 10 },
        { id: 'q_few_laps', section: 'S', area: 'A', name: 'FewLaps', ap: 20 },
      ]
      const effAp = new Map(relevantQuests.map((q) => [q.id, q.ap]))
      const dropRates = new Map([
        // Better continuous AP/drop (40/2.5 = 16), but at target=1 integer totalAp is 40 AP
        ['q_high_ap', [{ quest_id: 'q_high_ap', item_id: 'i1', drop_rate: 2.5 }]],
        // At target=1: 2 laps * 10 AP = 20 AP
        ['q_low_ap_b', [{ quest_id: 'q_low_ap_b', item_id: 'i1', drop_rate: 0.5 }]],
        ['q_low_ap_a', [{ quest_id: 'q_low_ap_a', item_id: 'i1', drop_rate: 0.5 }]],
        // At target=1: 1 lap * 20 AP = 20 AP (ties totalAp=20, wins on fewer laps: 1 < 2)
        ['q_few_laps', [{ quest_id: 'q_few_laps', item_id: 'i1', drop_rate: 1.0 }]],
      ])

      const best = selectBestSingleItemApQuest('i1', 1, relevantQuests, effAp, dropRates)
      expect(best?.id).toBe('q_few_laps')
      expect(best?.lap).toBe(1)
      expect((best?.ap ?? 0) * (best?.lap ?? 0)).toBe(20)

      // Without q_few_laps, q_low_ap_a and q_low_ap_b tie on totalAp=20, lap=2, rate=0.5 -> ascending ID 'q_low_ap_a'
      const bestTie = selectBestSingleItemApQuest(
        'i1',
        1,
        relevantQuests.slice(0, 3),
        effAp,
        dropRates
      )
      expect(bestTie?.id).toBe('q_low_ap_a')
      expect(bestTie?.lap).toBe(2)
    })

    it('selectBestSingleItemApQuest excludes pod quests when questPodCost * lap exceeds maxPods', () => {
      const relevantQuests = [
        { id: 'oc1', section: 'Ordeal', area: 'オーディール・コール', name: 'PodQuest', ap: 10 },
        { id: 'fq1', section: 'Free', area: '冬木', name: 'FreeQuest', ap: 20 },
      ]
      const effAp = new Map([
        ['oc1', 10],
        ['fq1', 20],
      ])
      const dropRates = new Map([
        ['oc1', [{ quest_id: 'oc1', item_id: 'i1', drop_rate: 0.5 }]],
        ['fq1', [{ quest_id: 'fq1', item_id: 'i1', drop_rate: 0.5 }]],
      ])

      // Target=2 needs 4 laps; oc1 needs 4 pods > maxPods=3 -> excluded, falls back to fq1
      const limited = selectBestSingleItemApQuest('i1', 2, relevantQuests, effAp, dropRates, {
        maxPods: 3,
      })
      expect(limited?.id).toBe('fq1')

      // With podFreeQuestIds containing oc1, pod cost is 0 -> oc1 is eligible and wins
      const podFree = selectBestSingleItemApQuest('i1', 2, relevantQuests, effAp, dropRates, {
        maxPods: 3,
        podFreeQuestIds: new Set(['oc1']),
      })
      expect(podFree?.id).toBe('oc1')
    })
  })

  describe('reconcileBothResults', () => {
    const makeResult = (
      objective: 'ap' | 'lap',
      total_ap: number,
      total_lap: number,
      questId = 'q1'
    ): Result => ({
      params: { objective, items: { i1: 10 }, quests: [questId] },
      quests: [
        { id: questId, section: 'S', area: 'A', name: questId, ap: 20, lap: total_lap },
      ],
      items: [{ id: 'i1', category: 'bronze', name: 'I1', count: 10 }],
      drop_rates: [
        { quest_id: questId, quest_name: questId, item_id: 'i1', item_name: 'I1', drop_rate: 1 },
      ],
      total_lap,
      total_ap,
      skipped_items: ['skipped_x'],
    })

    it('replaces ap with lap when lap has strictly lower total_ap, preserving ap.params and isolating arrays', () => {
      const ap = makeResult('ap', 220, 11, 'q_ap')
      const lap = makeResult('lap', 200, 10, 'q_lap')

      const reconciled = reconcileBothResults(ap, lap)
      expect(reconciled.ap.total_ap).toBe(200)
      expect(reconciled.ap.total_lap).toBe(10)
      expect(reconciled.ap.params.objective).toBe('ap')
      expect(reconciled.ap.quests[0].id).toBe('q_lap')
      expect(reconciled.ap.quests).not.toBe(reconciled.lap.quests)
      expect(reconciled.ap.skipped_items).not.toBe(reconciled.lap.skipped_items)
    })

    it('replaces ap with lap on equal total_ap when lap has strictly lower total_lap', () => {
      const ap = makeResult('ap', 200, 12, 'q_ap')
      const lap = makeResult('lap', 200, 10, 'q_lap')

      const reconciled = reconcileBothResults(ap, lap)
      expect(reconciled.ap.total_ap).toBe(200)
      expect(reconciled.ap.total_lap).toBe(10)
      expect(reconciled.ap.params.objective).toBe('ap')
    })

    it('symmetrically replaces lap with ap when ap has strictly lower total_lap or equal total_lap with lower total_ap', () => {
      const apBetterLap = makeResult('ap', 240, 9, 'q_ap')
      const lapWorseLap = makeResult('lap', 200, 10, 'q_lap')
      const r1 = reconcileBothResults(apBetterLap, lapWorseLap)
      // Simultaneous swap: lap beats ap on total_ap (200 < 240), ap beats lap on total_lap (9 < 10)
      expect(r1.ap.total_ap).toBe(200)
      expect(r1.ap.params.objective).toBe('ap')
      expect(r1.lap.total_lap).toBe(9)
      expect(r1.lap.params.objective).toBe('lap')

      const apTieBetterAp = makeResult('ap', 180, 10, 'q_ap')
      const lapTieWorseAp = makeResult('lap', 200, 10, 'q_lap')
      const r2 = reconcileBothResults(apTieBetterAp, lapTieWorseAp)
      expect(r2.lap.total_lap).toBe(10)
      expect(r2.lap.total_ap).toBe(180)
      expect(r2.lap.params.objective).toBe('lap')
      expect(r2.lap.quests).not.toBe(r2.ap.quests)
    })

    it('does not replace a feasible result with an empty/infeasible result', () => {
      const emptyAp: Result = {
        params: { objective: 'ap', items: { i1: 10 }, quests: [] },
        quests: [],
        items: [],
        drop_rates: [],
        total_lap: 0,
        total_ap: 0,
        skipped_items: [],
      }
      const feasibleLap = makeResult('lap', 200, 10, 'q_lap')
      const reconciled = reconcileBothResults(emptyAp, feasibleLap)
      expect(reconciled.ap).toBe(emptyAp)
      expect(reconciled.lap).toBe(feasibleLap)
    })

    it('replaces an over-budget mode with a compliant sibling regardless of AP or lap difference when skipped_items match', () => {
      const compliantAp: Result = {
        ...makeResult('ap', 1641, 66, 'q_ap'),
        total_pods: 4,
      }
      const overBudgetLap: Result = {
        ...makeResult('lap', 1723, 54, 'q_lap'),
        total_pods: 10,
        pod_budget_exceeded_by_rounding: true,
      }
      const r1 = reconcileBothResults(compliantAp, overBudgetLap)
      expect(r1.ap).toBe(compliantAp)
      expect(r1.lap.quests[0].id).toBe('q_ap')
      expect(r1.lap.total_lap).toBe(66)
      expect(r1.lap.total_pods).toBe(4)
      expect(r1.lap.pod_budget_exceeded_by_rounding).toBeUndefined()
      expect(r1.lap.params.objective).toBe('lap')

      const overBudgetAp: Result = {
        ...makeResult('ap', 1500, 70, 'q_ap'),
        total_pods: 10,
        pod_budget_exceeded_by_rounding: true,
      }
      const compliantLap: Result = {
        ...makeResult('lap', 1800, 60, 'q_lap'),
        total_pods: 8,
      }
      const r2 = reconcileBothResults(overBudgetAp, compliantLap)
      expect(r2.lap).toBe(compliantLap)
      expect(r2.ap.quests[0].id).toBe('q_lap')
      expect(r2.ap.total_ap).toBe(1800)
      expect(r2.ap.total_pods).toBe(8)
      expect(r2.ap.pod_budget_exceeded_by_rounding).toBeUndefined()
      expect(r2.ap.params.objective).toBe('ap')
    })

    it('does not replace an over-budget mode when skipped_items differ', () => {
      const compliantAp: Result = {
        ...makeResult('ap', 1600, 60, 'q_ap'),
        total_pods: 4,
        skipped_items: ['pod_only'],
      }
      const overBudgetLap: Result = {
        ...makeResult('lap', 1700, 50, 'q_lap'),
        total_pods: 10,
        pod_budget_exceeded_by_rounding: true,
        skipped_items: [],
      }
      const reconciled = reconcileBothResults(compliantAp, overBudgetLap)
      expect(reconciled.ap).toBe(compliantAp)
      expect(reconciled.lap).toBe(overBudgetLap)
    })
  })

  describe('mocks/all.json optimality invariants', () => {
    const mockDrops = loadMockDropsFixture()
    const allQuestIds = mockDrops.quests.map((q) => q.id)
    const uniqueItemIds = Array.from(new Set(mockDrops.drop_rates.map((dr) => dr.item_id)))

    const dropRateMapByQuest = new Map<string, Map<string, number>>()
    for (const dr of mockDrops.drop_rates) {
      if (dr.drop_rate <= 0) continue
      let itemMap = dropRateMapByQuest.get(dr.quest_id)
      if (!itemMap) {
        itemMap = new Map()
        dropRateMapByQuest.set(dr.quest_id, itemMap)
      }
      itemMap.set(dr.item_id, (itemMap.get(dr.item_id) ?? 0) + dr.drop_rate)
    }

    const findBestSingleItemLap = (itemId: string, target: number) => {
      let bestLap = Number.POSITIVE_INFINITY
      let bestApAtBestLap = Number.POSITIVE_INFINITY
      for (const q of mockDrops.quests) {
        const rate = dropRateMapByQuest.get(q.id)?.get(itemId) ?? 0
        if (rate <= 0) continue
        const laps = Math.ceil(target / rate - LP_EPSILON)
        const ap = laps * q.ap
        if (laps < bestLap || (laps === bestLap && ap < bestApAtBestLap)) {
          bestLap = laps
          bestApAtBestLap = ap
        }
      }
      return { bestLap, bestApAtBestLap }
    }

    const computeExpectedTotals = (quests: Result['quests']): Map<string, number> => {
      const totals = new Map<string, number>()
      for (const q of quests) {
        const questMap = dropRateMapByQuest.get(q.id)
        if (!questMap) continue
        for (const [itemId, rate] of questMap) {
          totals.set(itemId, (totals.get(itemId) ?? 0) + rate * q.lap)
        }
      }
      return totals
    }

    const wouldDecrementViolate = (
      questId: string,
      activeTargets: [string, number][],
      totals: Map<string, number>
    ): boolean => {
      const questMap = dropRateMapByQuest.get(questId)
      return activeTargets.some(([itemId, target]) => {
        const rate = questMap?.get(itemId) ?? 0
        return (totals.get(itemId) ?? 0) - rate < target - LP_EPSILON
      })
    }

    const assertFeasibleAndNonPrunable = (
      res: Result,
      items: Record<string, number>
    ) => {
      const skipped = new Set(res.skipped_items ?? [])
      const activeTargets = Object.entries(items).filter(([id]) => !skipped.has(id))
      const totals = computeExpectedTotals(res.quests)

      for (const [itemId, target] of activeTargets) {
        expect(totals.get(itemId) ?? 0).toBeGreaterThanOrEqual(target - LP_EPSILON)
      }
      for (const q of res.quests) {
        expect(wouldDecrementViolate(q.id, activeTargets, totals)).toBe(true)
      }
    }

    it('produces zero single-item lap tie-breaking AP waste across all 388 cases', () => {
      let checked = 0
      for (const itemId of uniqueItemIds) {
        for (const target of [1, 5, 10, 50]) {
          checked++
          const res = solve(mockDrops, {
            objective: 'lap',
            items: { [itemId]: target },
            quests: allQuestIds,
          })
          const { bestLap, bestApAtBestLap } = findBestSingleItemLap(itemId, target)
          expect(res.total_lap).toBe(bestLap)
          expect(res.total_ap).toBe(bestApAtBestLap)
        }
      }
      expect(checked).toBe(388)
    })

    it('produces zero suboptimal single-item AP plans across all 97 items at targets 1, 3, 5, and 10', () => {
      const findBestSingleItemAp = (itemId: string, target: number) => {
        let bestAp = Number.POSITIVE_INFINITY
        let bestLapAtBestAp = Number.POSITIVE_INFINITY
        for (const q of mockDrops.quests) {
          const rate = dropRateMapByQuest.get(q.id)?.get(itemId) ?? 0
          if (rate <= 0) continue
          const laps = Math.max(1, Math.ceil((target - LP_EPSILON) / rate))
          const ap = laps * q.ap
          if (ap < bestAp || (ap === bestAp && laps < bestLapAtBestAp)) {
            bestAp = ap
            bestLapAtBestAp = laps
          }
        }
        return { bestAp, bestLapAtBestAp }
      }

      let checked = 0
      for (const itemId of uniqueItemIds) {
        for (const target of [1, 3, 5, 10]) {
          checked += 1
          const res = solve(mockDrops, {
            objective: 'ap',
            items: { [itemId]: target },
            quests: allQuestIds,
          })
          const { bestAp, bestLapAtBestAp } = findBestSingleItemAp(itemId, target)
          expect(res.total_ap).toBe(bestAp)
          expect(res.total_lap).toBe(bestLapAtBestAp)
        }
      }
      expect(checked).toBe(388)

      // Explicit regression checks for items 61, 63, and 66 returning 20 AP instead of 40 AP at target 1
      for (const itemId of ['61', '63', '66']) {
        const res = solve(mockDrops, {
          objective: 'ap',
          items: { [itemId]: 1 },
          quests: allQuestIds,
        })
        expect(res.total_ap).toBe(20)
      }
      const item61 = solve(mockDrops, {
        objective: 'ap',
        items: { '61': 1 },
        quests: allQuestIds,
      })
      expect(item61.quests[0].id).toBe('024')
    })

    it('improves multi-item plans via 2-opt quest merging without violating constraints', () => {
      // Continuous LP picks q_a (0.2 laps -> ceil 1, 20 AP) + q_b (0.2 laps -> ceil 1, 20 AP) = 40 AP, 2 laps.
      // 2-opt destroy-and-repair merges both into q_shared (1 lap, 25 AP) saving 15 AP and 1 lap.
      const drops: Drops = {
        items: [
          { id: 'a', name: 'A', category: 'bronze' },
          { id: 'b', name: 'B', category: 'bronze' },
        ],
        quests: [
          { id: 'q_a', section: 'Free', area: 'X', name: 'A Only', ap: 20 },
          { id: 'q_b', section: 'Free', area: 'X', name: 'B Only', ap: 20 },
          { id: 'q_shared', section: 'Free', area: 'X', name: 'Shared', ap: 25 },
        ],
        drop_rates: [
          { quest_id: 'q_a', item_id: 'a', drop_rate: 1.0 },
          { quest_id: 'q_b', item_id: 'b', drop_rate: 1.0 },
          { quest_id: 'q_shared', item_id: 'a', drop_rate: 0.25 },
          { quest_id: 'q_shared', item_id: 'b', drop_rate: 0.25 },
        ],
        campaigns: [],
      } as unknown as Drops

      const res = solve(drops, {
        objective: 'ap',
        items: { a: 0.2, b: 0.2 },
        quests: ['q_a', 'q_b', 'q_shared'],
      })

      expect(res.quests.map((q) => [q.id, q.lap])).toEqual([['q_shared', 1]])
      expect(res.total_ap).toBe(25)
      expect(res.total_lap).toBe(1)
    })

    it('produces deterministic identical results across repeated solve and solveBoth calls on mocks/all.json', () => {
      const items = Object.fromEntries(uniqueItemIds.slice(0, 15).map((id, i) => [id, 2 + (i % 5)]))
      const ap1 = solve(mockDrops, { objective: 'ap', items, quests: allQuestIds })
      const ap2 = solve(mockDrops, { objective: 'ap', items, quests: allQuestIds })
      expect(ap2).toEqual(ap1)

      const both1 = solveBoth(mockDrops, { objective: 'both', items, quests: allQuestIds })
      const both2 = solveBoth(mockDrops, { objective: 'both', items, quests: allQuestIds })
      expect(both2).toEqual(both1)
    })

    it('never exceeds baseline rounded-LP AP or lap count and respects maxPods across multi-item workloads', () => {
      const smallCounts = [3, 2, 1]
      const workloads: Record<string, number>[] = [
        Object.fromEntries(uniqueItemIds.slice(0, 3).map((id, i) => [id, smallCounts.at(i) ?? 1])),
        Object.fromEntries(uniqueItemIds.slice(0, 5).map((id) => [id, 3])),
        Object.fromEntries(uniqueItemIds.slice(0, 10).map((id) => [id, 5])),
        Object.fromEntries(uniqueItemIds.slice(0, 20).map((id) => [id, 5])),
      ]
      const aggregatedDropsByQuest = new Map(
        mockDrops.quests.map((q) => [
          q.id,
          Array.from(dropRateMapByQuest.get(q.id) ?? [], ([item_id, drop_rate]) => ({
            quest_id: q.id,
            item_id,
            drop_rate,
          })),
        ])
      )
      const verifyWorkload = (items: Record<string, number>, maxPods?: number) => {
        const baseParams = {
          items,
          quests: allQuestIds,
          ...(maxPods !== undefined ? { maxPods } : {}),
        }
        const apRes = solve(mockDrops, { ...baseParams, objective: 'ap' })
        const lapRes = solve(mockDrops, { ...baseParams, objective: 'lap' })
        assertFeasibleAndNonPrunable(apRes, items)
        assertFeasibleAndNonPrunable(lapRes, items)
        if (maxPods !== undefined) {
          expect((apRes.total_pods ?? 0) <= maxPods || apRes.pod_budget_exceeded_by_rounding === true).toBe(true)
          expect((lapRes.total_pods ?? 0) <= maxPods || lapRes.pod_budget_exceeded_by_rounding === true).toBe(true)
        }
        const apRepruned = pruneRedundantLaps(
          apRes.quests,
          new Map(Object.entries(items)),
          aggregatedDropsByQuest,
          'ap'
        )
        expect(apRepruned.reduce((acc, q) => acc + q.ap * q.lap, 0)).toBe(apRes.total_ap)
      }

      for (const items of workloads) {
        verifyWorkload(items)
        verifyWorkload(items, 9)
      }
    })

    it('produces zero prunable laps, zero constraint violations, and zero solveBoth inversions across seeded multi-item trials', () => {
      let seed = 42
      const nextRand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 0x100000000
      }

      const pickTrialItems = (size: number): Record<string, number> => {
        const picked = new Set<string>()
        while (picked.size < size) {
          picked.add(uniqueItemIds[Math.floor(nextRand() * uniqueItemIds.length)])
        }
        return Object.fromEntries(
          Array.from(picked, (id) => [id, 1 + Math.floor(nextRand() * 50)])
        )
      }

      for (const size of [10, 25]) {
        for (let trial = 0; trial < 20; trial++) {
          const items = pickTrialItems(size)
          const both = solveBoth(mockDrops, {
            objective: 'both',
            items,
            quests: allQuestIds,
          })

          // Cross-mode dominance invariants
          expect(both.ap.total_ap).toBeLessThanOrEqual(both.lap.total_ap)
          expect(both.lap.total_lap).toBeLessThanOrEqual(both.ap.total_lap)

          assertFeasibleAndNonPrunable(both.ap, items)
          assertFeasibleAndNonPrunable(both.lap, items)
        }
      }
    })
  })

  describe('Storm Pod budget constraints', () => {
    const podDrops: Drops = {
      items: [
        { id: 'shared', name: 'Shared Mat', category: 'gold' },
        { id: 'podOnly', name: 'Pod Exclusive', category: 'gold' },
        { id: 'matA', name: 'Mat A', category: 'silver' },
        { id: 'matB', name: 'Mat B', category: 'silver' },
      ],
      quests: [
        { id: 'fq1', section: 'Free', area: '冬木', name: '未確認座標X-A', ap: 20 },
        { id: 'oc1', section: 'Ordeal', area: 'オーディール・コール', name: '白紙化地球A', ap: 40 },
        { id: 'gd1', section: 'Grand', area: '冠位研鑽戦〔剣〕', name: '研鑽戦VII', ap: 40 },
        { id: 'ocA', section: 'Ordeal', area: 'オーディール・コール', name: '白紙化A', ap: 40 },
        { id: 'ocB', section: 'Ordeal', area: 'オーディール・コール', name: '白紙化B', ap: 40 },
        { id: 'fqA', section: 'Free', area: 'オルレアン', name: 'ティエール', ap: 20 },
        { id: 'fqB', section: 'Free', area: 'セプテム', name: 'ガリア', ap: 20 },
      ],
      drop_rates: [
        { quest_id: 'fq1', item_id: 'shared', drop_rate: 0.25 },
        { quest_id: 'oc1', item_id: 'shared', drop_rate: 1.5 },
        { quest_id: 'oc1', item_id: 'podOnly', drop_rate: 1.0 },
        { quest_id: 'gd1', item_id: 'shared', drop_rate: 1.2 },
        { quest_id: 'ocA', item_id: 'matA', drop_rate: 1.0 },
        { quest_id: 'ocB', item_id: 'matB', drop_rate: 1.0 },
        { quest_id: 'fqA', item_id: 'matA', drop_rate: 0.2 },
        { quest_id: 'fqB', item_id: 'matB', drop_rate: 0.2 },
      ],
      campaigns: [],
    } as unknown as Drops

    it('uses zero pod quests when maxPods is 0 for solvable items', () => {
      const res = solve(podDrops, {
        objective: 'ap',
        items: { shared: 10 },
        quests: ['fq1', 'oc1', 'gd1'],
        maxPods: 0,
      })

      expect(res.quests.map((q) => q.id)).toEqual(['fq1'])
      expect(res.total_pods).toBe(0)
      expect(res.total_lap).toBe(40)
    })

    it('returns an empty result when an item drops only in pod quests and maxPods is 0', () => {
      const res = solve(podDrops, {
        objective: 'ap',
        items: { podOnly: 5 },
        quests: ['fq1', 'oc1'],
        maxPods: 0,
      })

      expect(res.quests).toEqual([])
      expect(res.items).toEqual([])
      expect(res.total_lap).toBe(0)
      expect(res.total_pods).toBe(0)
      expect(res.skipped_items).toEqual(['podOnly'])
    })

    it('constrains pod-consuming laps to maxPods when positive', () => {
      const res = solve(podDrops, {
        objective: 'ap',
        items: { shared: 30 },
        quests: ['fq1', 'oc1'],
        maxPods: 9,
      })

      const oc1 = res.quests.find((q) => q.id === 'oc1')
      const fq1 = res.quests.find((q) => q.id === 'fq1')
      expect(oc1?.lap).toBe(9)
      expect(fq1).toBeDefined()
      expect(res.total_pods).toBe(9)
      expect(res.pod_budget_exceeded_by_rounding).toBeUndefined()
    })

    it('treats podFreeQuestIds as 0 pods even when maxPods is 0', () => {
      const res = solve(
        podDrops,
        {
          objective: 'ap',
          items: { shared: 12 },
          quests: ['fq1', 'oc1', 'gd1'],
          maxPods: 0,
        },
        { podFreeQuestIds: new Set(['gd1']) }
      )

      expect(res.quests.map((q) => q.id)).toEqual(['gd1'])
      expect(res.total_pods).toBe(0)
    })

    it('handles rounding overshoot above maxPods via bounded re-solve or rounding flag', () => {
      // Continuous LP with maxPods=3 splits 1.5 laps on ocA + 1.5 laps on ocB -> ceil gives 2+2=4 > 3.
      // Bounded re-solve with tightenedMaxPods=2 brings ceiled pods <= 3 using fqA/fqB for the rest.
      const res = solve(podDrops, {
        objective: 'ap',
        items: { matA: 1.5, matB: 1.5 },
        quests: ['ocA', 'ocB', 'fqA', 'fqB'],
        maxPods: 3,
      })

      expect(res.quests.length).toBeGreaterThan(0)
      expect((res.total_pods ?? 0) <= 3 || res.pod_budget_exceeded_by_rounding === true).toBe(true)

      // When no free-quest fallback exists, rounding overshoot must flag pod_budget_exceeded_by_rounding.
      const flagged = solve(podDrops, {
        objective: 'ap',
        items: { matA: 1.5, matB: 1.5 },
        quests: ['ocA', 'ocB'],
        maxPods: 3,
      })
      expect(flagged.total_pods).toBe(4)
      expect(flagged.pod_budget_exceeded_by_rounding).toBe(true)
    })

    it('keeps identical allocation when maxPods is omitted and computes total_pods', () => {
      const res = solve(podDrops, {
        objective: 'ap',
        items: { shared: 15 },
        quests: ['fq1', 'oc1'],
      })
      expect(res.quests.map((q) => [q.id, q.lap])).toEqual([['oc1', 10]])
      expect(res.total_pods).toBe(10)
    })

    it('repairs multi-step pod rounding overshoots within bounded tightening attempts', () => {
      // 4 pod quests each needing 0.5 laps -> sum = 2.0 <= maxPods=3, so initial ceil gives
      // 1+1+1+1 = 4 pods (overshoot 1). Single-shot tightening to cap=2 STILL allows all 4 quests
      // at 0.5 laps (sum = 2.0 <= 2 -> ceil = 4 > 3). A 2nd tightening step to cap=1 forces
      // at most 2 pod quests (ceil <= 2 <= 3), repairing the overshoot without dropping items.
      const multiStepDrops: Drops = {
        items: [
          { id: 'm1', name: 'M1', category: 'gold' },
          { id: 'm2', name: 'M2', category: 'gold' },
          { id: 'm3', name: 'M3', category: 'gold' },
          { id: 'm4', name: 'M4', category: 'gold' },
        ],
        quests: [
          { id: 'p1', section: 'Ordeal', area: 'オーディール・コール', name: 'P1', ap: 40 },
          { id: 'p2', section: 'Ordeal', area: 'オーディール・コール', name: 'P2', ap: 40 },
          { id: 'p3', section: 'Ordeal', area: 'オーディール・コール', name: 'P3', ap: 40 },
          { id: 'p4', section: 'Ordeal', area: 'オーディール・コール', name: 'P4', ap: 40 },
          { id: 'f1', section: 'Free', area: '冬木', name: 'F1', ap: 20 },
          { id: 'f2', section: 'Free', area: '冬木', name: 'F2', ap: 20 },
          { id: 'f3', section: 'Free', area: '冬木', name: 'F3', ap: 20 },
          { id: 'f4', section: 'Free', area: '冬木', name: 'F4', ap: 20 },
        ],
        drop_rates: [
          { quest_id: 'p1', item_id: 'm1', drop_rate: 1.0 },
          { quest_id: 'p2', item_id: 'm2', drop_rate: 1.0 },
          { quest_id: 'p3', item_id: 'm3', drop_rate: 1.0 },
          { quest_id: 'p4', item_id: 'm4', drop_rate: 1.0 },
          { quest_id: 'f1', item_id: 'm1', drop_rate: 0.2 },
          { quest_id: 'f2', item_id: 'm2', drop_rate: 0.2 },
          { quest_id: 'f3', item_id: 'm3', drop_rate: 0.2 },
          { quest_id: 'f4', item_id: 'm4', drop_rate: 0.2 },
        ],
        campaigns: [],
      } as unknown as Drops

      const res = solve(multiStepDrops, {
        objective: 'ap',
        items: { m1: 0.5, m2: 0.5, m3: 0.5, m4: 0.5 },
        quests: ['p1', 'p2', 'p3', 'p4', 'f1', 'f2', 'f3', 'f4'],
        maxPods: 3,
      })

      expect(res.quests.length).toBeGreaterThan(0)
      expect(res.skipped_items).toEqual([])
      expect(res.total_pods).toBeLessThanOrEqual(3)
      expect(res.pod_budget_exceeded_by_rounding).toBeUndefined()
    })

    it('falls back to maxPods: 0 baseline when fractional pod rounding increases AP', () => {
      // Continuous LP prefers oc1 (40 AP / 2.0 = 20 AP/item) for 0.5 laps = 20 AP,
      // but Math.ceil rounds oc1 to 1 lap = 40 AP, whereas free quest fq1 needs 1 lap = 25 AP.
      const monoDrops: Drops = {
        items: [{ id: 'm1', name: 'M1', category: 'gold' }],
        quests: [
          { id: 'fq1', section: 'Free', area: '冬木', name: 'FQ1', ap: 25 },
          { id: 'oc1', section: 'Ordeal', area: 'オーディール・コール', name: 'OC1', ap: 40 },
        ],
        drop_rates: [
          { quest_id: 'fq1', item_id: 'm1', drop_rate: 1.0 },
          { quest_id: 'oc1', item_id: 'm1', drop_rate: 2.0 },
        ],
        campaigns: [],
      } as unknown as Drops

      const zeroRes = solve(monoDrops, {
        objective: 'ap',
        items: { m1: 1 },
        quests: ['fq1', 'oc1'],
        maxPods: 0,
      })
      const cappedRes = solve(monoDrops, {
        objective: 'ap',
        items: { m1: 1 },
        quests: ['fq1', 'oc1'],
        maxPods: 3,
      })

      expect(zeroRes.total_ap).toBe(25)
      expect(cappedRes.total_ap).toBe(25)
      expect(cappedRes.total_pods).toBe(0)
      expect(cappedRes.params.maxPods).toBe(3)
    })

    it('eliminates cap violations and zero-pod AP regressions on mocks/all.json regression bundles', () => {
      const mockDrops = loadMockDropsFixture()
      const allQuestIds = mockDrops.quests.map((q) => q.id)

      // Cap violation regression: both ap and lap stay <= 9 pods without rounding flag
      const capRes = solveBoth(mockDrops, {
        objective: 'both',
        items: { '12': 8, '22': 4, '52': 11, '64': 5, '66': 6, '05': 9 },
        quests: allQuestIds,
        maxPods: 9,
      })
      expect(capRes.ap.total_pods).toBeLessThanOrEqual(9)
      expect(capRes.lap.total_pods).toBeLessThanOrEqual(9)
      expect(capRes.ap.pod_budget_exceeded_by_rounding).toBeUndefined()
      expect(capRes.lap.pod_budget_exceeded_by_rounding).toBeUndefined()

      // Zero-pod monotonicity regression: ap mode never exceeds maxPods: 0 baseline
      const monoItems = { '28': 1, '36': 5, '56': 2, '63': 3 }
      const zeroBaseline = solveBoth(mockDrops, {
        objective: 'both',
        items: monoItems,
        quests: allQuestIds,
        maxPods: 0,
      })
      expect(zeroBaseline.ap.total_ap).toBeLessThanOrEqual(416)
      for (const maxPods of [3, 6, 9]) {
        const res = solveBoth(mockDrops, {
          objective: 'both',
          items: monoItems,
          quests: allQuestIds,
          maxPods,
        })
        expect(res.ap.total_ap).toBeLessThanOrEqual(zeroBaseline.ap.total_ap)
        expect(res.ap.total_pods).toBeLessThanOrEqual(maxPods)
        expect(res.lap.total_pods).toBeLessThanOrEqual(maxPods)
      }
    })

    it('excludes pod-constrained quests in single-item AP mode when questPodCost * lap exceeds maxPods', () => {
      // Single item target=4: oc1 needs ceil(4 / 1.5) = 3 laps (3 pods, 120 AP).
      // With maxPods=2, oc1 alone is excluded (3 > 2), so solver respects maxPods <= 2.
      const res = solve(podDrops, {
        objective: 'ap',
        items: { shared: 4 },
        quests: ['fq1', 'oc1'],
        maxPods: 2,
      })
      expect(res.total_pods).toBeLessThanOrEqual(2)
      expect(res.pod_budget_exceeded_by_rounding).toBeUndefined()
    })
  })
})

describe('item count bounds and analytic lap pruning', () => {
  it('partitionRequestedItems clamps counts above MAX_ITEM_COUNT and ignores non-finite/non-positive values', () => {
    const quests = [{ id: 'q1', section: 'Free', area: 'A', name: 'Q1', ap: 20 }]
    const dropRatesByQuest = new Map([
      ['q1', [{ quest_id: 'q1', item_id: 'i1', drop_rate: 0.5 }]],
    ])
    const { constraints, skippedItems } = partitionRequestedItems(
      {
        i1: 1e17,
        i_missing: 5_000_000,
        i_inf: Number.POSITIVE_INFINITY,
        i_nan: Number.NaN,
        i_neg: -10,
        i_zero: 0,
      },
      quests,
      dropRatesByQuest
    )
    expect(constraints.get('i1')).toBe(MAX_ITEM_COUNT)
    expect(constraints.size).toBe(1)
    expect(skippedItems).toEqual(['i_missing'])
  })

  it('pruneRedundantLaps terminates immediately on 1e17, Number.MAX_SAFE_INTEGER, and multi-million laps while preserving constraints', () => {
    const dropRatesByQuest = new Map([
      [
        'q_big',
        [
          { quest_id: 'q_big', item_id: 'i1', drop_rate: 0.5 },
          { quest_id: 'q_big', item_id: 'i_zero', drop_rate: 0 },
          { quest_id: 'q_big', item_id: 'i_neg', drop_rate: -0.2 },
        ],
      ],
      ['q_aux', [{ quest_id: 'q_aux', item_id: 'i1', drop_rate: 0.5 }]],
    ])

    // Unsafe integer (1e17): guarded and returns immediately without hanging
    const unsafeQuests: Result['quests'] = [
      { id: 'q_big', section: 'S', area: 'A', name: 'Big', ap: 40, lap: 1e17 },
    ]
    const prunedUnsafeAp = pruneRedundantLaps(
      unsafeQuests,
      new Map([['i1', 100]]),
      dropRatesByQuest,
      'ap'
    )
    const prunedUnsafeLap = pruneRedundantLaps(
      unsafeQuests,
      new Map([['i1', 100]]),
      dropRatesByQuest,
      'lap'
    )
    expect(prunedUnsafeAp).toHaveLength(1)
    expect(prunedUnsafeLap).toHaveLength(1)

    // Number.MAX_SAFE_INTEGER: analytically pruned in O(1) to exact target (200 laps * 0.5 = 100)
    const maxSafeQuests: Result['quests'] = [
      {
        id: 'q_big',
        section: 'S',
        area: 'A',
        name: 'Big',
        ap: 40,
        lap: Number.MAX_SAFE_INTEGER,
      },
    ]
    for (const objective of ['ap', 'lap'] as const) {
      const pruned = pruneRedundantLaps(
        maxSafeQuests,
        new Map([['i1', 100]]),
        dropRatesByQuest,
        objective
      )
      expect(pruned.map((q) => [q.id, q.lap])).toEqual([['q_big', 200]])
    }

    // Multi-million laps across two quests: prunes high-AP quest first in ap mode and preserves constraint
    const multiMillionQuests: Result['quests'] = [
      { id: 'q_big', section: 'S', area: 'A', name: 'Big', ap: 40, lap: 5_000_000 },
      { id: 'q_aux', section: 'S', area: 'A', name: 'Aux', ap: 20, lap: 5_000_000 },
    ]
    const prunedMultiAp = pruneRedundantLaps(
      multiMillionQuests,
      new Map([['i1', 1_000_000]]),
      dropRatesByQuest,
      'ap'
    )
    expect(prunedMultiAp.map((q) => [q.id, q.lap])).toEqual([['q_aux', 2_000_000]])

    const prunedMultiLap = pruneRedundantLaps(
      multiMillionQuests,
      new Map([['i1', 1_000_000]]),
      dropRatesByQuest,
      'lap'
    )
    const lapTotalItems = prunedMultiLap.reduce((acc, q) => acc + q.lap * 0.5, 0)
    expect(lapTotalItems).toBeGreaterThanOrEqual(1_000_000 - LP_EPSILON)
    expect(prunedMultiLap.reduce((acc, q) => acc + q.lap, 0)).toBe(2_000_000)
  })

  it.each([
    ['1e17', 1e17],
    ['Number.MAX_SAFE_INTEGER', Number.MAX_SAFE_INTEGER],
    ['multi-million (5_000_000)', 5_000_000],
  ])('solveBoth terminates promptly and satisfies clamped constraints for %s', (_label, count) => {
    const drops: Drops = {
      items: [{ id: '00', name: 'Item 00', category: 'bronze' }],
      quests: [{ id: '021', section: 'Free', area: 'Fuyuki', name: 'Q021', ap: 15 }],
      drop_rates: [{ quest_id: '021', item_id: '00', drop_rate: 0.4 }],
      campaigns: [],
    } as unknown as Drops

    const res = solveBoth(drops, {
      objective: 'both',
      items: { '00': count },
      quests: ['021'],
    })

    const expectedLaps = Math.ceil((MAX_ITEM_COUNT - LP_EPSILON) / 0.4)
    expect(res.ap.quests).toHaveLength(1)
    expect(res.ap.total_lap).toBe(expectedLaps)
    expect(res.lap.total_lap).toBe(expectedLaps)
    expect(res.ap.items[0]?.count).toBeGreaterThanOrEqual(MAX_ITEM_COUNT)
    expect(res.lap.items[0]?.count).toBeGreaterThanOrEqual(MAX_ITEM_COUNT)
  })
})
