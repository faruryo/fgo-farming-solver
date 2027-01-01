// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useServantNp } from './use-servant-np'

describe('useServantNp', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('失敗した後に取り直すとき、読み込み中に前の失敗を出さない', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockReturnValueOnce(new Promise(() => {}))
    vi.stubGlobal('fetch', fetchMock)
    const view = renderHook(({ enabled }) => useServantNp(enabled), { initialProps: { enabled: true } })
    await waitFor(() => expect(view.result.current.status).toBe('error'))
    view.rerender({ enabled: false })
    view.rerender({ enabled: true })
    expect(view.result.current.status).toBe('loading')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
