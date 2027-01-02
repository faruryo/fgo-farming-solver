import { describe, expect, it } from 'vitest'
import { applyViewPatch, DEFAULT_MATERIAL_VIEW, hasViewFilter, parseMaterialView } from './material-view'

describe('parseMaterialView', () => {
  it('keeps valid values', () => {
    const v = { class: 'saber', rarities: [5, 4], servantFilter: 'level-missing', sortMode: 'fou-asc', npLv: 5, npType: 'support' }
    expect(parseMaterialView(v)).toEqual(v)
  })

  it('falls back per field for unknown values', () => {
    expect(parseMaterialView({ class: 'gone', rarities: [5, 9, '4', 5], servantFilter: 'x', sortMode: 'new' }))
      .toEqual({ ...DEFAULT_MATERIAL_VIEW, rarities: [5], sortMode: 'new' })
  })

  it('keeps an old saved value without the NP fields', () => {
    const old = { class: 'saber', rarities: [5], servantFilter: 'hide-done', sortMode: 'new' }
    expect(parseMaterialView(old)).toEqual({ ...old, npLv: 0, npType: 'all' })
  })

  it('drops unknown NP filter values', () => {
    for (const npLv of [6, 1.5, '3', null]) expect(parseMaterialView({ npLv }).npLv).toBe(0)
    expect(parseMaterialView({ npType: 'buster' }).npType).toBe('all')
  })

  it('returns defaults for broken storage', () => {
    for (const item of [null, 'str', [1], undefined]) expect(parseMaterialView(item)).toEqual(DEFAULT_MATERIAL_VIEW)
  })
})

describe('hasViewFilter', () => {
  it('ignores sort order', () => {
    expect(hasViewFilter({ ...DEFAULT_MATERIAL_VIEW, sortMode: 'new' })).toBe(false)
    expect(hasViewFilter({ ...DEFAULT_MATERIAL_VIEW, rarities: [5] })).toBe(true)
    expect(hasViewFilter({ ...DEFAULT_MATERIAL_VIEW, npLv: 1 })).toBe(true)
    expect(hasViewFilter({ ...DEFAULT_MATERIAL_VIEW, npType: 'aoe' })).toBe(true)
  })
})

describe('applyViewPatch', () => {
  const saved = { ...DEFAULT_MATERIAL_VIEW, class: 'saber' as const, sortMode: 'new' as const }
  it('patches the saved view normally', () => {
    expect(applyViewPatch(false, saved, () => ({ rarities: [5] }))).toEqual({ ...saved, rarities: [5] })
  })
  it('patches from defaults while overridden by #svt jump', () => {
    expect(applyViewPatch(true, saved, () => ({ rarities: [5] }))).toEqual({ ...DEFAULT_MATERIAL_VIEW, rarities: [5] })
  })
})
