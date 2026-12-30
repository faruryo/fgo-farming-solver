import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetDrops = vi.fn()
vi.mock('../../../lib/get-drops', () => ({
  getDrops: () => mockGetDrops(),
}))

import { GET } from './route'

describe('GET /api/drops', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns drop data with public caching headers on success', async () => {
    const dropData = [{ quest: '冬木 X-C', drops: { '6501': 0.5 } }]
    mockGetDrops.mockResolvedValue(dropData)

    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(dropData)
    expect(res.headers.get('cache-control')).toBe(
      'public, max-age=300, stale-while-revalidate=3600',
    )
  })

  it('returns 500 with Cache-Control: no-store when getDrops throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetDrops.mockRejectedValue(new Error('KV read failure'))

    const res = await GET()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Internal Server Error' })
    expect(res.headers.get('cache-control')).toBe('no-store')
    errorSpy.mockRestore()
  })
})
