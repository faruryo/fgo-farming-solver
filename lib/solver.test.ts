import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  solve,
  solveBoth,
  computeEffectiveAp,
  filterActiveCampaigns,
  partitionRequestedItems,
} from './solver'
import { Drops } from './get-drops'
import { Params } from '../interfaces/api'
import { Campaign } from '../interfaces/fgodrop'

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
  const loadMockDrops = (): Drops => {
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

  const mockDrops = loadMockDrops()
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
    expect(smallBoth.ap.total_ap).toBe(1280)
    expect(smallBoth.ap.total_lap).toBe(60)
    expect(smallBoth.ap.quests).toHaveLength(3)
    expect(smallBoth.lap.total_ap).toBe(1540)
    expect(smallBoth.lap.total_lap).toBe(59)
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
    expect(xlBoth.ap.total_ap).toBe(65951)
    expect(xlBoth.ap.total_lap).toBe(2215)
    expect(xlBoth.ap.quests).toHaveLength(27)
    expect(xlBoth.lap.total_ap).toBe(70337)
    expect(xlBoth.lap.total_lap).toBe(1896)
    expect(xlBoth.lap.quests).toHaveLength(16)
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
