// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useShownOrder } from './use-shown-order'

describe('useShownOrder', () => {
  it('順が同じでも、折りたたみの中身が変われば古いと知らせ、resort まで動かさない', () => {
    const { result, rerender } = renderHook(({ quiet }) => useShownOrder([{ id: 1 }, { id: 2, quiet }], 'k'), {
      initialProps: { quiet: false },
    })
    rerender({ quiet: true })
    expect([result.current.stale, result.current.shown[1].quiet]).toEqual([true, false])
    act(() => result.current.resort())
    expect([result.current.stale, result.current.shown[1].quiet]).toEqual([false, true])
  })
})
