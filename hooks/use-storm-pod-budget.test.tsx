// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { STORAGE_KEYS } from '../lib/constants/storage-keys'
import { useStormPodBudget } from './use-storm-pod-budget'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  localStorage.clear()
})

describe('useStormPodBudget', () => {
  it('defaults to null without writing to localStorage on initial mount', () => {
    const { result } = renderHook(() => useStormPodBudget())
    expect(result.current.maxPods).toBeNull()
    expect(localStorage.getItem(STORAGE_KEYS.FARMING_MAX_PODS)).toBeNull()
  })

  it('restores stored non-negative integer and falls back to null on invalid values', async () => {
    localStorage.setItem(STORAGE_KEYS.FARMING_MAX_PODS, '9')
    const { result, unmount } = renderHook(() => useStormPodBudget())
    await waitFor(() => expect(result.current.maxPods).toBe(9))
    unmount()

    localStorage.setItem(STORAGE_KEYS.FARMING_MAX_PODS, '"corrupt"')
    const { result: corruptResult } = renderHook(() => useStormPodBudget())
    await waitFor(() => expect(corruptResult.current.maxPods).toBeNull())
  })

  it('persists updates to localStorage and sanitizes invalid writes to null', async () => {
    const { result } = renderHook(() => useStormPodBudget())

    act(() => {
      result.current.setMaxPods(6)
    })
    await waitFor(() => {
      expect(result.current.maxPods).toBe(6)
      expect(localStorage.getItem(STORAGE_KEYS.FARMING_MAX_PODS)).toBe('6')
    })

    act(() => {
      result.current.setMaxPods(-3)
    })
    await waitFor(() => {
      expect(result.current.maxPods).toBeNull()
      expect(localStorage.getItem(STORAGE_KEYS.FARMING_MAX_PODS)).toBe('null')
    })
  })

  it('synchronizes updates across two mounted hook instances via ls-sync', async () => {
    const first = renderHook(() => useStormPodBudget())
    const second = renderHook(() => useStormPodBudget())

    act(() => {
      first.result.current.setMaxPods(9)
    })

    await waitFor(() => {
      expect(second.result.current.maxPods).toBe(9)
    })

    act(() => {
      second.result.current.setMaxPods(null)
    })

    await waitFor(() => {
      expect(first.result.current.maxPods).toBeNull()
    })
  })
})
