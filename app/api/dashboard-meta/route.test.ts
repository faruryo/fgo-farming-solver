import { describe, expect, it, vi } from 'vitest'

const getDashboardMeta = vi.fn()
vi.mock('../../../lib/get-dashboard-meta', () => ({
  getDashboardMeta: () => getDashboardMeta(),
}))
const getEvents = vi.fn()
vi.mock('../../../lib/get-events', () => ({ getEvents: () => getEvents() }))

const { GET } = await import('./route')

describe('GET /api/dashboard-meta', () => {
  it('adds lottery event ids from event_data_json and sets public Cache-Control on 200', async () => {
    getDashboardMeta.mockResolvedValueOnce({ events: [], gachas: [], updatedAt: 1 })
    getEvents.mockResolvedValueOnce({ events: [{ id: 80500 }, { id: 80510 }], updatedAt: 0 })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=3600')
    expect(await res.json()).toEqual({ events: [], gachas: [], updatedAt: 1, availableLotteryEventIds: [80500, 80510] })
  })

  it('sets public Cache-Control on 200 when getDashboardMeta returns null', async () => {
    getDashboardMeta.mockResolvedValueOnce(null)
    getEvents.mockResolvedValueOnce({ events: [], updatedAt: 0 })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=3600')
    expect(await res.json()).toEqual({ events: [], gachas: [], updatedAt: 0, availableLotteryEventIds: [] })
  })

  it('still returns dashboard meta with an empty id list when getEvents throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getDashboardMeta.mockResolvedValueOnce({ events: [], gachas: [], updatedAt: 1 })
    getEvents.mockRejectedValueOnce(new Error('kv down'))
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=3600')
    expect(await res.json()).toEqual({ events: [], gachas: [], updatedAt: 1, availableLotteryEventIds: [] })
  })

  it('sets Cache-Control: no-store on 500 error responses', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getDashboardMeta.mockRejectedValueOnce(new Error('kv failure'))
    getEvents.mockResolvedValueOnce({ events: [], updatedAt: 0 })
    const res = await GET()
    expect(res.status).toBe(500)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ error: 'Internal Server Error' })
  })
})
