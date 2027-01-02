// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useServantNp } from './use-servant-np'

describe('useServantNp', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('失敗した後に取り直すとき、読み込み中に前の失敗を出さない', async () => {
    const fetchNp = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockReturnValueOnce(new Promise(() => {}))
    const fetchMock = vi.fn(async (url: string) => (url === '/api/servant-np' ? fetchNp() : new Response('', { status: 503 })))
    vi.stubGlobal('fetch', fetchMock)
    const view = renderHook(({ enabled }) => useServantNp(enabled), { initialProps: { enabled: true } })
    await waitFor(() => expect(view.result.current.status).toBe('error'))
    view.rerender({ enabled: false })
    view.rerender({ enabled: true })
    expect(view.result.current.status).toBe('loading')
    expect(fetchNp).toHaveBeenCalledTimes(2)
  })
})
