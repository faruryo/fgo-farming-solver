// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { countsOrEmpty, itemCountsOrEmpty, recordOrEmpty, useLocalStorage } from './use-local-storage'
import { mergeChaldeaState } from './use-chaldea-state-merger'
import { ChaldeaState, ServantState, createChaldeaState } from './create-chaldea-state'

describe('useLocalStorage change notifications', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('does not report the initial default write as a user change, but reports later edits', async () => {
    const onSync = vi.fn()
    window.addEventListener('ls-sync', onSync)

    const { result } = renderHook(() =>
      useLocalStorage('test/default-write', { count: 0 }),
    )

    await waitFor(() => {
      expect(localStorage.getItem('test/default-write')).toBe('{"count":0}')
    })
    expect(onSync).not.toHaveBeenCalled()

    act(() => {
      result.current[1]({ count: 1 })
    })

    await waitFor(() => {
      expect(localStorage.getItem('test/default-write')).toBe('{"count":1}')
    })
    expect(onSync).toHaveBeenCalledTimes(1)
    expect(onSync.mock.calls[0][0]).toBeInstanceOf(CustomEvent)
    expect((onSync.mock.calls[0][0] as CustomEvent).detail).toEqual({
      key: 'test/default-write',
    })

    window.removeEventListener('ls-sync', onSync)
  })

  it('ignores a corrupted value synced from another tab instead of throwing', async () => {
    const { result } = renderHook(() =>
      useLocalStorage('test/corrupted-sync', { count: 0 }),
    )

    await waitFor(() => {
      expect(localStorage.getItem('test/corrupted-sync')).toBe('{"count":0}')
    })

    localStorage.setItem('test/corrupted-sync', '{not valid json')
    act(() => {
      window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: 'test/corrupted-sync' } }))
    })

    expect(result.current[0]).toEqual({ count: 0 })
  })
})

describe('useLocalStorage + mergeChaldeaState integration (material state)', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  // Only the full persist -> ls-sync -> onGet -> persist loop reproduces the
  // bug; a direct mergeChaldeaState call skips it.
  const readMaterial = () =>
    JSON.parse(localStorage.getItem('material') ?? '{}') as ChaldeaState

  it('does not clobber a disabled servant\'s start via the persist -> ls-sync -> onGet -> persist loop', async () => {
    const initialState = createChaldeaState(['1'])
    const editedTargets: ServantState['targets'] = {
      ascension: { disabled: false, ranges: [{ start: 3, end: 4 }] },
      skill: {
        disabled: false,
        ranges: [
          { start: 7, end: 10 },
          { start: 7, end: 10 },
          { start: 7, end: 10 },
        ],
      },
      appendSkill: {
        disabled: false,
        ranges: [
          { start: 1, end: 10 },
          { start: 1, end: 10 },
          { start: 1, end: 10 },
          { start: 1, end: 10 },
          { start: 1, end: 10 },
        ],
      },
    }

    // Pre-seed localStorage as if servant "1" was already owned with an
    // edited start, saved by a prior session.
    const owned: ChaldeaState = { '1': { disabled: false, targets: editedTargets } }
    localStorage.setItem('material', JSON.stringify(owned))

    const onGet = (state: ChaldeaState) => mergeChaldeaState(initialState, state)
    const { result } = renderHook(() =>
      useLocalStorage<ChaldeaState>('material', initialState, { onGet })
    )

    // Initial mount reads localStorage through onGet and picks up the
    // pre-seeded, edited start.
    await waitFor(() => {
      expect(result.current[0]['1'].targets.ascension.ranges[0].start).toBe(3)
    })

    // User toggles the servant to unowned. This is the raw setState the
    // component calls -- it does not go through onGet itself.
    act(() => {
      result.current[1]({ '1': { disabled: true, targets: editedTargets } })
    })

    // The persist effect writes the new (disabled) state to localStorage.
    await waitFor(() => {
      expect(readMaterial()['1'].disabled).toBe(true)
    })

    // Simulate another hook instance (other component/tab) handling the
    // resync this persist just fired: re-read, re-run onGet, persist again.
    act(() => {
      window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: 'material' } }))
    })

    await waitFor(() => {
      expect(readMaterial()['1'].targets.ascension.ranges[0].start).toBe(3)
    })

    const finalStored = readMaterial()
    expect(finalStored['1'].targets.skill.ranges.every((r) => r.start === 7)).toBe(true)
    expect(finalStored['1'].targets.appendSkill.ranges.every((r) => r.start === 1)).toBe(true)
  })

  it('does not clobber a newly-owned servant with no prior individual entry via the persist -> ls-sync -> onGet -> persist loop', async () => {
    const initialState = createChaldeaState(['all', '1'])

    // Pre-seed localStorage with only the global "all" template (skill target
    // 9), as if the user applied a global goal but servant "1" (newly added
    // to the catalog) has never been individually saved before.
    const allOnly: ChaldeaState = {
      all: {
        disabled: true,
        targets: {
          ascension: { disabled: false, ranges: [{ start: 0, end: 4 }] },
          skill: {
            disabled: false,
            ranges: [
              { start: 1, end: 9 },
              { start: 1, end: 9 },
              { start: 1, end: 9 },
            ],
          },
          appendSkill: {
            disabled: false,
            ranges: [
              { start: 0, end: 10 },
              { start: 0, end: 10 },
              { start: 0, end: 10 },
              { start: 0, end: 10 },
              { start: 0, end: 10 },
            ],
          },
        },
      },
    }
    localStorage.setItem('material', JSON.stringify(allOnly))

    const onGet = (state: ChaldeaState) => mergeChaldeaState(initialState, state)
    const { result } = renderHook(() =>
      useLocalStorage<ChaldeaState>('material', initialState, { onGet })
    )

    // Initial mount synthesizes servant "1" from the "all" template: unowned,
    // target inherited (end 9), current level at default (start 1).
    await waitFor(() => {
      expect(result.current[0]['1'].disabled).toBe(true)
      expect(result.current[0]['1'].targets.skill.ranges[0].end).toBe(9)
    })

    // User marks servant "1" as owned and sets skill current levels (as the
    // "所持" toggle + skill-level clicks do, via functional setState).
    const ownedTargets: ServantState['targets'] = {
      ascension: { disabled: false, ranges: [{ start: 4, end: 4 }] },
      skill: {
        disabled: false,
        ranges: [
          { start: 9, end: 9 },
          { start: 10, end: 9 },
          { start: 9, end: 9 },
        ],
      },
      appendSkill: {
        disabled: true,
        ranges: [
          { start: 1, end: 0 },
          { start: 1, end: 0 },
          { start: 1, end: 0 },
          { start: 1, end: 0 },
          { start: 1, end: 0 },
        ],
      },
    }
    act(() => {
      result.current[1]((prev) => ({
        ...prev,
        '1': { disabled: false, targets: ownedTargets },
      }))
    })

    await waitFor(() => {
      expect(readMaterial()['1'].disabled).toBe(false)
    })

    // Simulate another hook instance (other component/tab) handling the
    // resync this persist just fired: re-read, re-run onGet, persist again.
    act(() => {
      window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: 'material' } }))
    })

    await waitFor(() => {
      expect(readMaterial()['1'].disabled).toBe(false)
    })

    const finalStored = readMaterial()
    expect(finalStored['1'].targets.skill.ranges.map((r) => r.start)).toEqual([9, 10, 9])
  })
})

describe('recordOrEmpty', () => {
  it.each([null, undefined, [1, 2], 'text', 3, true])('object でない保存値（%j）は空の object にする', (stored) => {
    expect(recordOrEmpty(stored)).toEqual({})
  })

  it('object はそのまま返す', () => {
    const stored = { 1: 2 }
    expect(recordOrEmpty(stored)).toBe(stored)
  })

  it('保存値が null でも onGet で初期値の形に読み、保存値は書き換えない', async () => {
    localStorage.setItem('test/null-record', 'null')
    const { result } = renderHook(() =>
      useLocalStorage<Record<string, number>>('test/null-record', {}, { lazyWrite: true, onGet: recordOrEmpty })
    )
    await waitFor(() => expect(result.current[0]).toEqual({}))
    expect(localStorage.getItem('test/null-record')).toBe('null')
  })
})

describe('useLocalStorage lazyWrite', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('does not persist the default on mount, but persists and syncs user edits', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const onSync = vi.fn()
    window.addEventListener('ls-sync', onSync)

    const { result } = renderHook(() =>
      useLocalStorage('test/lazy', { count: 0 }, { lazyWrite: true }),
    )
    await new Promise((r) => setTimeout(r, 0))
    expect(setItem).not.toHaveBeenCalled()

    const setter = result.current[1]
    act(() => {
      result.current[1]({ count: 1 })
    })
    await waitFor(() => {
      expect(localStorage.getItem('test/lazy')).toBe('{"count":1}')
    })
    expect(onSync).toHaveBeenCalledTimes(1)
    expect(result.current[1]).toBe(setter)

    window.removeEventListener('ls-sync', onSync)
  })

  it('does not write values synced from another instance, even via onGet', async () => {
    const onGet = (v: { count: number; migrated?: boolean }) => ({ ...v, migrated: true })
    const { result } = renderHook(() =>
      useLocalStorage<{ count: number; migrated?: boolean }>(
        'test/lazy-sync',
        { count: 0 },
        { lazyWrite: true, onGet },
      ),
    )
    await new Promise((r) => setTimeout(r, 0))

    localStorage.setItem('test/lazy-sync', '{"count":5}')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    act(() => {
      window.dispatchEvent(new CustomEvent('ls-sync', { detail: { key: 'test/lazy-sync' } }))
    })

    await waitFor(() => expect(result.current[0]).toEqual({ count: 5, migrated: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.getItem('test/lazy-sync')).toBe('{"count":5}')
  })
})

describe('countsOrEmpty / itemCountsOrEmpty', () => {
  it('所持数は有限の数でない値の品目だけを外す', () => {
    expect(countsOrEmpty({ 6516: 'abc', 6517: 3, 6518: null, 6519: Infinity })).toEqual({ 6517: 3 })
    expect(countsOrEmpty([1, 2])).toEqual({})
  })

  it('周回目標は入力欄の文字列を残し、数として読めない値の品目だけを外す', () => {
    expect(itemCountsOrEmpty({ a: '', b: '5', c: 7, d: 'abc', e: null, f: {} })).toEqual({ a: '', b: '5', c: 7 })
    expect(itemCountsOrEmpty(null)).toEqual({})
  })
})

describe('useLocalStorage repairOnGet', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it.each([
    ['null', '{}'],
    ['[1,2]', '{}'],
    ['{"6516":"abc","6517":3}', '{"6517":3}'],
  ])('壊れた保存値 %s を読むと補正値 %s を書き戻し、同期の dirty にしない通知だけを出す', async (stored, repaired) => {
    localStorage.setItem('test/repair', stored)
    const onSync = vi.fn()
    window.addEventListener('ls-sync', onSync)

    const { result } = renderHook(() =>
      useLocalStorage<Record<string, number>>('test/repair', {}, { onGet: countsOrEmpty, repairOnGet: true })
    )

    await waitFor(() => expect(result.current[0]).toEqual(JSON.parse(repaired)))
    await new Promise((r) => setTimeout(r, 0))
    expect(localStorage.getItem('test/repair')).toBe(repaired)
    expect(onSync).toHaveBeenCalledTimes(1)
    expect((onSync.mock.calls[0][0] as CustomEvent).detail).toEqual({ key: 'test/repair', derived: true })

    window.removeEventListener('ls-sync', onSync)
  })

  it('lazyWrite でも壊れた保存値は書き戻す', async () => {
    localStorage.setItem('test/repair-lazy', 'null')
    const { result } = renderHook(() =>
      useLocalStorage<Record<string, number>>('test/repair-lazy', {}, { lazyWrite: true, onGet: countsOrEmpty, repairOnGet: true })
    )
    await waitFor(() => expect(result.current[0]).toEqual({}))
    expect(localStorage.getItem('test/repair-lazy')).toBe('{}')
  })

  it('正しい保存値は書き換えず、通知も出さない', async () => {
    localStorage.setItem('test/repair-ok', '{"6517":3}')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const onSync = vi.fn()
    window.addEventListener('ls-sync', onSync)

    const { result } = renderHook(() =>
      useLocalStorage<Record<string, number>>('test/repair-ok', {}, { onGet: countsOrEmpty, repairOnGet: true })
    )

    await waitFor(() => expect(result.current[0]).toEqual({ 6517: 3 }))
    await new Promise((r) => setTimeout(r, 0))
    expect(setItem).not.toHaveBeenCalled()
    expect(onSync).not.toHaveBeenCalled()

    window.removeEventListener('ls-sync', onSync)
  })

  it('他のタブから届いた壊れた値も補正して書き戻す', async () => {
    const { result } = renderHook(() =>
      useLocalStorage<Record<string, number>>('test/repair-sync', {}, { onGet: countsOrEmpty, repairOnGet: true })
    )
    await waitFor(() => expect(localStorage.getItem('test/repair-sync')).toBe('{}'))

    localStorage.setItem('test/repair-sync', '{"1":"x","2":4}')
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'test/repair-sync' }))
    })

    await waitFor(() => expect(result.current[0]).toEqual({ 2: 4 }))
    expect(localStorage.getItem('test/repair-sync')).toBe('{"2":4}')
  })
})

describe('useLocalStorage の読み終えた印', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  /** 描画ごとの [値, 印] を順に残す。 */
  const recordRenders = <T,>(key: () => string, initial: T, options?: { useInitial?: boolean; lazyWrite?: boolean }) => {
    const renders: [T, boolean][] = []
    const hook = renderHook(() => {
      const result = useLocalStorage<T>(key(), initial, options)
      renders.push([result[0], result[2]])
      return result
    })
    return { renders, ...hook }
  }

  it('最初の描画では印が立たず初期値で、印が立った描画では値が保存値になっている', async () => {
    localStorage.setItem('test/loaded', '{"count":5}')
    const { renders, result } = recordRenders(() => 'test/loaded', { count: 0 })

    await waitFor(() => expect(result.current[2]).toBe(true))
    expect(renders[0]).toEqual([{ count: 0 }, false])
    const loaded = renders.filter(([, flag]) => flag)
    expect(loaded.length).toBeGreaterThan(0)
    for (const [value] of loaded) expect(value).toEqual({ count: 5 })
  })

  it('保存値が無ければ、印が立った描画の値は初期値', async () => {
    const { renders, result } = recordRenders(() => 'test/loaded-none', { count: 0 }, { lazyWrite: true })

    await waitFor(() => expect(result.current[2]).toBe(true))
    expect(renders[0]).toEqual([{ count: 0 }, false])
    for (const [value] of renders.filter(([, flag]) => flag)) expect(value).toEqual({ count: 0 })
    expect(localStorage.getItem('test/loaded-none')).toBeNull()
  })

  it('useInitial でもマウント後に印が立ち、値は初期値のまま', async () => {
    localStorage.setItem('test/loaded-initial', '{"count":5}')
    const { renders, result } = recordRenders(() => 'test/loaded-initial', { count: 0 }, { useInitial: true })

    await waitFor(() => expect(result.current[2]).toBe(true))
    expect(renders[0]).toEqual([{ count: 0 }, false])
    expect(result.current[0]).toEqual({ count: 0 })
  })

  it('キーを変えた描画では印が立たず、新しいキーを読み終えると立つ', async () => {
    localStorage.setItem('test/key-a', '1')
    localStorage.setItem('test/key-b', '2')
    let key = 'test/key-a'
    const { renders, result, rerender } = recordRenders(() => key, 0, { lazyWrite: true })
    await waitFor(() => expect(result.current[2]).toBe(true))
    expect(result.current[0]).toBe(1)

    const before = renders.length
    key = 'test/key-b'
    rerender()

    expect(renders.at(before)).toEqual([1, false])
    await waitFor(() => expect(result.current[2]).toBe(true))
    expect(result.current[0]).toBe(2)
    for (const [value] of renders.slice(before).filter(([, flag]) => flag)) expect(value).toBe(2)
  })
})

describe('useLocalStorage cross-tab StorageEvent and quota resilience', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('ignores StorageEvent for unrelated keys without calling localStorage.getItem or re-rendering', async () => {
    localStorage.setItem('test/my-key', '{"count":3}')
    let renderCount = 0
    const { result } = renderHook(() => {
      renderCount += 1
      return useLocalStorage('test/my-key', { count: 0 })
    })

    await waitFor(() => expect(result.current[0]).toEqual({ count: 3 }))

    const rendersBefore = renderCount
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem')

    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'test/other-key', newValue: '"x"' }))
    })

    expect(getItemSpy).not.toHaveBeenCalled()
    expect(renderCount).toBe(rendersBefore)
  })

  it('resets state to initialState when a matching StorageEvent arrives after removeItem', async () => {
    localStorage.setItem('test/removable', '{"count":7}')
    const { result } = renderHook(() =>
      useLocalStorage('test/removable', { count: 0 }, { lazyWrite: true }),
    )

    await waitFor(() => expect(result.current[0]).toEqual({ count: 7 }))

    localStorage.removeItem('test/removable')
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'test/removable', newValue: null }))
    })

    await waitFor(() => expect(result.current[0]).toEqual({ count: 0 }))
  })

  it('resets state to initialState when a StorageEvent with key: null arrives after localStorage.clear()', async () => {
    localStorage.setItem('test/clearable', '{"count":9}')
    const { result } = renderHook(() =>
      useLocalStorage('test/clearable', { count: 0 }, { lazyWrite: true }),
    )

    await waitFor(() => expect(result.current[0]).toEqual({ count: 9 }))

    localStorage.clear()
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }))
    })

    await waitFor(() => expect(result.current[0]).toEqual({ count: 0 }))
  })

  it('keeps repaired state in React and emits no uncaught error when repairOnGet hits QuotaExceededError', async () => {
    localStorage.setItem('test/repair-quota', '{"6516":"bad","6517":4}')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onSync = vi.fn()
    window.addEventListener('ls-sync', onSync)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    const { result } = renderHook(() =>
      useLocalStorage<Record<string, number>>('test/repair-quota', {}, { onGet: countsOrEmpty, repairOnGet: true }),
    )

    await waitFor(() => expect(result.current[0]).toEqual({ 6517: 4 }))
    expect(onSync).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalled()

    window.removeEventListener('ls-sync', onSync)
  })

  it('keeps React state functional and emits no uncaught error or ls-sync when persistence hits QuotaExceededError', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onSync = vi.fn()
    window.addEventListener('ls-sync', onSync)

    const { result } = renderHook(() =>
      useLocalStorage('test/persist-quota', { count: 0 }, { lazyWrite: true }),
    )
    await waitFor(() => expect(result.current[2]).toBe(true))

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    act(() => {
      result.current[1]({ count: 42 })
    })

    await waitFor(() => expect(result.current[0]).toEqual({ count: 42 }))
    expect(onSync).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalled()

    window.removeEventListener('ls-sync', onSync)
  })
})
