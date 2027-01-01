// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { isCloudSyncKey, STORAGE_KEYS } from '../lib/constants/storage-keys'
import { useGachaWanted, useNpSkip } from './use-gacha-wanted'

const KEY = STORAGE_KEYS.GACHA_WANTED
const stored = (): unknown => JSON.parse(localStorage.getItem(KEY) ?? 'null')
const open = async () => {
  const view = renderHook(() => useGachaWanted())
  await waitFor(() => expect(view.result.current.loaded).toBe(true))
  return view.result
}

describe('useGachaWanted', () => {
  beforeEach(() => localStorage.clear())

  it('開いただけでは保存値を作らない', async () => {
    const result = await open()
    await new Promise(r => setTimeout(r, 0))
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(result.current.wanted.size).toBe(0)
  })

  it('保存した印に重ねて付け外しする', async () => {
    localStorage.setItem(KEY, '{"1":true}')
    const result = await open()
    act(() => result.current.setWanted([2], true))
    expect([...result.current.wanted]).toEqual([1, 2])
    act(() => result.current.setWanted([1], false))
    expect([...result.current.wanted]).toEqual([2])
    expect(stored()).toEqual({ 2: true })
  })

  it('別のタブで付けた印を残して、渡した騎だけを付け外しする', async () => {
    localStorage.setItem(KEY, '{"1":true,"2":true}')
    const result = await open()
    act(() => result.current.setWanted([1, 2], false))
    expect(stored()).toEqual({})
    act(() => {
      localStorage.setItem(KEY, '{"3":true}')
      window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
    })
    act(() => result.current.setWanted([1, 2], true))
    expect(stored()).toEqual({ 1: true, 2: true, 3: true })
  })

  it.each(['null', '[1,2]', '"x"', '{"1":"yes","2":true}', '{broken'])('壊れた保存値 %s でも落ちない', async raw => {
    localStorage.setItem(KEY, raw)
    const result = await open()
    expect([...result.current.wanted]).toEqual(raw.includes('"2":true') ? [2] : [])
  })

  it('「ほしい」と「重ねなくていい」は、片方を付けるともう片方を外す', async () => {
    const result = renderHook(() => ({ ...useGachaWanted(), ...useNpSkip() })).result
    await waitFor(() => expect(result.current.loaded).toBe(true))
    const marks = () => [[...result.current.wanted], [...result.current.skipped]]
    act(() => result.current.setWanted([1, 2], true))
    expect(localStorage.getItem(STORAGE_KEYS.LUCKY_BAG_NP_SKIP)).toBeNull()
    act(() => result.current.setSkipped([1], true))
    expect(marks()).toEqual([[2], [1]])
    act(() => result.current.setWanted([1], true))
    expect(marks()).toEqual([[1, 2], []])
    expect(stored()).toEqual({ 1: true, 2: true })
    act(() => result.current.setSkipped([2], false))
    expect(marks()).toEqual([[1, 2], []])
  })

  it('印と並び順はクラウド同期の対象にしない', () => {
    expect(isCloudSyncKey(KEY)).toBe(false)
    expect(isCloudSyncKey(STORAGE_KEYS.LUCKY_BAG_SORT_MODE)).toBe(false)
    expect(isCloudSyncKey(STORAGE_KEYS.LUCKY_BAG_NP_VIEW)).toBe(false)
    expect(isCloudSyncKey(STORAGE_KEYS.LUCKY_BAG_NP_SKIP)).toBe(false)
  })
})
