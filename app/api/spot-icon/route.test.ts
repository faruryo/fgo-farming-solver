import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { origin, region } from '../../../constants/atlasacademy'

const jsonResponse = (body: unknown, ok = true) =>
  ({
    ok,
    json: async () => body,
  }) as Response

const loadRoute = async () => import('./route')

describe('GET /api/spot-icon', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns { imageUrl: null } without calling fetch for missing, non-numeric, or zero aaQuestId', async () => {
    const { GET } = await loadRoute()

    for (const query of ['', '?aaQuestId=abc', '?aaQuestId=0']) {
      const res = await GET(new NextRequest(`http://localhost/api/spot-icon${query}`))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ imageUrl: null })
      expect(res.headers.get('cache-control')).toBeNull()
    }

    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('resolves spot image via Atlas Academy fetches with 86400s Cache-Control and caches result', async () => {
    const { GET } = await loadRoute()
    const spotImageUrl = 'https://static.atlasacademy.io/JP/Spot/spot_101.png'

    mockFetch
      .mockResolvedValueOnce(jsonResponse({ warId: 100, spotId: 101 }))
      .mockResolvedValueOnce(
        jsonResponse({
          banner: 'https://static.atlasacademy.io/JP/War/war_100.png',
          spots: [{ id: 101, image: spotImageUrl }],
        }),
      )

    const first = await GET(new NextRequest('http://localhost/api/spot-icon?aaQuestId=93000101'))
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ imageUrl: spotImageUrl })
    expect(first.headers.get('cache-control')).toBe(
      'public, max-age=86400, stale-while-revalidate=604800',
    )
    const firstFetchCall = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(firstFetchCall[0]).toBe(`${origin}/nice/${region}/quest/93000101/1`)
    expect(firstFetchCall[1]?.signal).toBeInstanceOf(AbortSignal)
    expect(mockFetch).toHaveBeenNthCalledWith(2, `${origin}/nice/${region}/war/100`)

    // Second request for the same quest hits spotIconCache with no additional fetches
    const second = await GET(new NextRequest('http://localhost/api/spot-icon?aaQuestId=93000101'))
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual({ imageUrl: spotImageUrl })
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('falls back to war banner when spot image is missing and reuses cached war data across quests', async () => {
    const { GET } = await loadRoute()
    const bannerUrl = 'https://static.atlasacademy.io/JP/War/war_200.png'
    const spot202Image = 'https://static.atlasacademy.io/JP/Spot/spot_202.png'

    mockFetch
      .mockResolvedValueOnce(jsonResponse({ warId: 200, spotId: 201 }))
      .mockResolvedValueOnce(
        jsonResponse({
          banner: bannerUrl,
          spots: [{ id: 202, image: spot202Image }],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ warId: 200, spotId: 202 }))

    const first = await GET(new NextRequest('http://localhost/api/spot-icon?aaQuestId=93000201'))
    expect(await first.json()).toEqual({ imageUrl: bannerUrl })

    // Second quest in the same war only fetches quest endpoint; war data comes from warSpotCache
    const second = await GET(new NextRequest('http://localhost/api/spot-icon?aaQuestId=93000202'))
    expect(await second.json()).toEqual({ imageUrl: spot202Image })
    expect(mockFetch).toHaveBeenCalledTimes(3)
  })

  it('falls back to { imageUrl: null } when quest fetch is non-OK or lacks warId/spotId', async () => {
    const { GET } = await loadRoute()

    mockFetch.mockResolvedValueOnce(jsonResponse({}, false))
    const notFoundRes = await GET(
      new NextRequest('http://localhost/api/spot-icon?aaQuestId=93000301'),
    )
    expect(notFoundRes.status).toBe(200)
    expect(await notFoundRes.json()).toEqual({ imageUrl: null })

    mockFetch.mockResolvedValueOnce(jsonResponse({ warId: 300 }))
    const missingSpotRes = await GET(
      new NextRequest('http://localhost/api/spot-icon?aaQuestId=93000302'),
    )
    expect(missingSpotRes.status).toBe(200)
    expect(await missingSpotRes.json()).toEqual({ imageUrl: null })
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('falls back to { imageUrl: null } when war fetch is non-OK or fetch throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { GET } = await loadRoute()

    mockFetch
      .mockResolvedValueOnce(jsonResponse({ warId: 400, spotId: 401 }))
      .mockResolvedValueOnce(jsonResponse({}, false))

    const badWarRes = await GET(
      new NextRequest('http://localhost/api/spot-icon?aaQuestId=93000401'),
    )
    expect(badWarRes.status).toBe(200)
    expect(await badWarRes.json()).toEqual({ imageUrl: null })

    mockFetch.mockRejectedValueOnce(new Error('network timeout'))
    const errorRes = await GET(
      new NextRequest('http://localhost/api/spot-icon?aaQuestId=93000402'),
    )
    expect(errorRes.status).toBe(200)
    expect(await errorRes.json()).toEqual({ imageUrl: null })
    expect(errorRes.headers.get('cache-control')).toBeNull()

    errorSpy.mockRestore()
  })
})
