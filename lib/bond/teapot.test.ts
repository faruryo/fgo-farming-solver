import { describe, expect, it } from 'vitest'
import { allocateTeapotRuns, maxUsefulTeapotRuns } from './teapot'

describe('maxUsefulTeapotRuns', () => {
  it.each([
    [0, 0],
    [-3, 0],
    [1, 0],
    [2, 1],
    [5, 2],
    [114, 57],
  ])('runsWithoutTeapot=%i → maxUseful=%i', (runsWithoutTeapot, expected) => {
    expect(maxUsefulTeapotRuns(runsWithoutTeapot)).toBe(expected)
  })
})

describe('allocateTeapotRuns', () => {
  it('returns empty map when stock is null, zero, or negative', () => {
    const demands = [{ questId: 'q1', area: 'オーディール・コール', effectiveAp: 40, runsWithoutTeapot: 20 }]
    expect(allocateTeapotRuns(demands, null)).toEqual(new Map())
    expect(allocateTeapotRuns(demands, 0)).toEqual(new Map())
    expect(allocateTeapotRuns(demands, -5)).toEqual(new Map())
  })

  it('conserves global stock across distinct quests and breaks ties deterministically by questId', () => {
    const demands = [
      { questId: '192', area: 'オーディール・コール', effectiveAp: 40, runsWithoutTeapot: 114 },
      { questId: '190', area: 'オーディール・コール', effectiveAp: 40, runsWithoutTeapot: 114 },
      { questId: '191', area: 'オーディール・コール', effectiveAp: 40, runsWithoutTeapot: 114 },
    ]
    const allocated = allocateTeapotRuns(demands, 20)
    expect(allocated).toEqual(
      new Map([
        ['190', 20],
        ['191', 0],
        ['192', 0],
      ]),
    )
    const total = [...allocated.values()].reduce((sum, n) => sum + n, 0)
    expect(total).toBe(20)
  })

  it('prioritizes pod-consuming quests with highest effectiveAp first', () => {
    const demands = [
      { questId: 'daily-40', area: '修練場（月）', effectiveAp: 40, runsWithoutTeapot: 30 },
      { questId: 'ordeal-20', area: 'オーディール・コール', effectiveAp: 20, runsWithoutTeapot: 10 },
      { questId: 'grand-40', area: '冠位研鑽戦', effectiveAp: 40, runsWithoutTeapot: 10 },
      { questId: 'daily-20', area: '修練場（月）', effectiveAp: 20, runsWithoutTeapot: 30 },
    ]
    // grand-40 caps at 5, ordeal-20 caps at 5, remaining 4 goes to daily-40
    const allocated = allocateTeapotRuns(demands, 14)
    expect(allocated).toEqual(
      new Map([
        ['grand-40', 5],
        ['ordeal-20', 5],
        ['daily-40', 4],
        ['daily-20', 0],
      ]),
    )
  })

  it('groups servants sharing the same quest using the max runsWithoutTeapot and ignores null entries', () => {
    const demands = [
      { questId: 'grand', area: '冠位研鑽戦', effectiveAp: 40, runsWithoutTeapot: 10 },
      { questId: 'grand', area: '冠位研鑽戦', effectiveAp: 40, runsWithoutTeapot: 25 },
      { questId: 'broken', area: '冠位研鑽戦', effectiveAp: 40, runsWithoutTeapot: null },
    ]
    // max is 25 -> floor(25 / 2) = 12
    expect(allocateTeapotRuns(demands, 20)).toEqual(new Map([['grand', 12]]))
  })
})
