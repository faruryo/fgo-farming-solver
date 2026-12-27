import { describe, it, expect } from 'vitest'
import {
  STORM_POD_STOCK_CAP,
  computeTotalPods,
  normalizeMaxPods,
  parseMaxPodsParam,
  parseStoredMaxPods,
  questPodCost,
  resolveResultPodSummary,
} from './storm-pod'

describe('lib/farming/storm-pod', () => {
  it('defines STORM_POD_STOCK_CAP as 9', () => {
    expect(STORM_POD_STOCK_CAP).toBe(9)
  })

  describe('normalizeMaxPods', () => {
    it.each([
      [undefined, undefined],
      [Number.NaN, undefined],
      [Number.POSITIVE_INFINITY, undefined],
      [-1, undefined],
      [0, 0],
      [9, 9],
      [4.9, 4],
    ])('normalizes %s -> %s', (input, expected) => {
      expect(normalizeMaxPods(input)).toBe(expected)
    })
  })

  describe('parseMaxPodsParam', () => {
    it.each([
      [null, undefined],
      [undefined, undefined],
      ['', undefined],
      ['  ', undefined],
      ['-1', undefined],
      ['3.5', undefined],
      ['abc', undefined],
      ['0', 0],
      ['9', 9],
      [' 12 ', 12],
    ])('parses %s -> %s', (input, expected) => {
      expect(parseMaxPodsParam(input)).toBe(expected)
    })
  })

  describe('parseStoredMaxPods', () => {
    it.each([
      [null, null],
      [undefined, null],
      ['', null],
      ['unlimited', null],
      [-5, null],
      [1.5, null],
      [{}, null],
      [0, 0],
      [9, 9],
      ['0', 0],
      ['9', 9],
    ])('parses stored %s -> %s', (input, expected) => {
      expect(parseStoredMaxPods(input)).toBe(expected)
    })
  })

  describe('questPodCost & computeTotalPods', () => {
    const podQuest = { id: 'OC1', area: 'オーディール・コール', lap: 4 }
    const grandDuel = { id: 'GD1', area: '冠位研鑽戦〔剣〕', lap: 3 }
    const freeQuest = { id: 'FQ1', area: '冬木', lap: 10 }

    it('charges 1 pod for pod areas unless included in podFreeQuestIds', () => {
      expect(questPodCost(podQuest)).toBe(1)
      expect(questPodCost(grandDuel)).toBe(1)
      expect(questPodCost(freeQuest)).toBe(0)
      expect(questPodCost(grandDuel, new Set(['GD1']))).toBe(0)
    })

    it('sums ceiled laps of non-free pod-consuming quests', () => {
      expect(computeTotalPods([podQuest, grandDuel, freeQuest])).toBe(7)
      expect(computeTotalPods([podQuest, grandDuel, freeQuest], new Set(['GD1']))).toBe(4)
    })
  })

  describe('resolveResultPodSummary', () => {
    it('uses stored total_pods when present', () => {
      const summary = resolveResultPodSummary({
        total_pods: 9,
        total_ap: 360,
        quests: [{ id: 'FQ1', area: '冬木', lap: 9 }],
      })
      expect(summary.totalPods).toBe(9)
      expect(summary.estimatedDays).toBeGreaterThan(0)
    })

    it('derives totalPods from quests for legacy results without total_pods', () => {
      const summary = resolveResultPodSummary({
        total_ap: 400,
        quests: [
          { id: 'OC1', area: 'オーディール・コール', lap: 10 },
          { id: 'FQ1', area: '冬木', lap: 5 },
        ],
      })
      expect(summary.totalPods).toBe(10)
      expect(summary.estimatedDays).toBe(3)
    })
  })
})
