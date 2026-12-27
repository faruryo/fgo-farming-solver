import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockCanAccessFs = vi.fn<() => Promise<boolean>>()
const mockGetCloudflareContext = vi.fn()

vi.mock('./data-source', () => ({
  canAccessFs: mockCanAccessFs,
}))

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: mockGetCloudflareContext,
}))

const { fetchJsonWithCache } = await import('./cache')

describe('fetchJsonWithCache (Cloudflare Cache API)', () => {
  const TEST_URL = 'https://api.atlasacademy.io/export/JP/nice_item.json'
  const originalWindow = globalThis.window
  const originalCaches = globalThis.caches
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.clearAllMocks()
    // Ensure server/Workers environment (typeof window === 'undefined')
    vi.stubGlobal('window', undefined)
    mockCanAccessFs.mockResolvedValue(false)
    mockGetCloudflareContext.mockImplementation(() => {
      throw new Error('No Cloudflare context')
    })
  })

  afterEach(() => {
    vi.stubGlobal('window', originalWindow)
    vi.stubGlobal('caches', originalCaches)
    vi.stubGlobal('fetch', originalFetch)
    vi.restoreAllMocks()
  })

  it('returns cached JSON from caches.default on warm Workers calls with 0 upstream fetches', async () => {
    const cachedPayload = [{ id: 1, name: 'QP' }]
    const mockMatch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(cachedPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    const mockPut = vi.fn().mockResolvedValue(undefined)
    const mockFetch = vi.fn()

    vi.stubGlobal('caches', { default: { match: mockMatch, put: mockPut } })
    vi.stubGlobal('fetch', mockFetch)

    const result = await fetchJsonWithCache<typeof cachedPayload>(TEST_URL)

    expect(result).toEqual(cachedPayload)
    expect(mockMatch).toHaveBeenCalledTimes(1)
    expect(mockFetch).not.toHaveBeenCalled()
    expect(mockPut).not.toHaveBeenCalled()
  })

  it('fetches upstream on cache miss and populates caches.default with max-age=1800 via ctx.waitUntil', async () => {
    const upstreamPayload = [{ id: 6503, name: '英雄の証' }]
    const mockMatch = vi.fn().mockResolvedValue(undefined)
    const mockPut = vi.fn().mockResolvedValue(undefined)
    const waitUntilPromises: Promise<unknown>[] = []
    const mockWaitUntil = vi.fn((promise: Promise<unknown>) => {
      waitUntilPromises.push(promise)
    })

    mockGetCloudflareContext.mockReturnValue({
      ctx: { waitUntil: mockWaitUntil },
    })

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(upstreamPayload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': 'session=abc',
        },
      })
    )

    vi.stubGlobal('caches', { default: { match: mockMatch, put: mockPut } })
    vi.stubGlobal('fetch', mockFetch)

    const result = await fetchJsonWithCache<typeof upstreamPayload>(TEST_URL)

    expect(result).toEqual(upstreamPayload)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch).toHaveBeenCalledWith(TEST_URL)
    expect(mockWaitUntil).toHaveBeenCalledTimes(1)
    await Promise.all(waitUntilPromises)
    expect(mockPut).toHaveBeenCalledTimes(1)

    const storedResponse = mockPut.mock.calls[0]?.[1] as Response
    expect(storedResponse.headers.get('Cache-Control')).toBe(
      'public, max-age=1800'
    )
    expect(storedResponse.headers.get('Set-Cookie')).toBeNull()
    await expect(storedResponse.json()).resolves.toEqual(upstreamPayload)
  })

  it('populates caches.default directly when getCloudflareContext is unavailable', async () => {
    const upstreamPayload = [{ id: 6501, name: '鳳凰の羽根' }]
    const mockMatch = vi.fn().mockResolvedValue(undefined)
    const mockPut = vi.fn().mockResolvedValue(undefined)
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(upstreamPayload), { status: 200 })
    )

    vi.stubGlobal('caches', { default: { match: mockMatch, put: mockPut } })
    vi.stubGlobal('fetch', mockFetch)

    const result = await fetchJsonWithCache<typeof upstreamPayload>(TEST_URL)

    expect(result).toEqual(upstreamPayload)
    expect(mockPut).toHaveBeenCalledTimes(1)
    const storedResponse = mockPut.mock.calls[0]?.[1] as Response
    expect(storedResponse.headers.get('Cache-Control')).toBe(
      'public, max-age=1800'
    )
  })

  it('falls back silently to fetch(url) when caches.default is absent', async () => {
    const upstreamPayload = { ok: true }
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(upstreamPayload), { status: 200 })
    )

    vi.stubGlobal('caches', undefined)
    vi.stubGlobal('fetch', mockFetch)

    const result = await fetchJsonWithCache<typeof upstreamPayload>(TEST_URL)

    expect(result).toEqual(upstreamPayload)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('falls back silently when caches.default.match or put throws', async () => {
    const upstreamPayload = { recovered: true }
    const mockMatch = vi.fn().mockRejectedValue(new Error('Cache read error'))
    const mockPut = vi.fn().mockRejectedValue(new Error('Cache write error'))
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(upstreamPayload), { status: 200 })
    )

    vi.stubGlobal('caches', { default: { match: mockMatch, put: mockPut } })
    vi.stubGlobal('fetch', mockFetch)

    const resultOnMatchError =
      await fetchJsonWithCache<typeof upstreamPayload>(TEST_URL)
    expect(resultOnMatchError).toEqual(upstreamPayload)
    expect(mockFetch).toHaveBeenCalledTimes(1)

    // Now test put failure after a clean cache miss
    mockMatch.mockResolvedValueOnce(undefined)
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify(upstreamPayload), { status: 200 })
    )

    const resultOnPutError =
      await fetchJsonWithCache<typeof upstreamPayload>(TEST_URL)
    expect(resultOnPutError).toEqual(upstreamPayload)
    expect(mockPut).toHaveBeenCalledTimes(1)
  })

  it('logs and rejects without caching on non-OK upstream response', async () => {
    const mockMatch = vi.fn().mockResolvedValue(undefined)
    const mockPut = vi.fn()
    const mockFetch = vi
      .fn()
      .mockResolvedValue(new Response('Server Error', { status: 503 }))
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {})

    vi.stubGlobal('caches', { default: { match: mockMatch, put: mockPut } })
    vi.stubGlobal('fetch', mockFetch)

    await expect(fetchJsonWithCache(TEST_URL)).rejects.toThrow(
      'Fetch failed with status 503'
    )
    expect(mockPut).not.toHaveBeenCalled()
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      `Fetch failed for ${TEST_URL}:`,
      expect.any(Error)
    )
  })

  it('keeps browser fetchJsonWithCache behavior unchanged (bypasses canAccessFs and caches.default)', async () => {
    vi.stubGlobal('window', {})
    const mockMatch = vi.fn()
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ fromBrowser: true }),
    })

    vi.stubGlobal('caches', { default: { match: mockMatch, put: vi.fn() } })
    vi.stubGlobal('fetch', mockFetch)

    const result = await fetchJsonWithCache<{ fromBrowser: boolean }>(TEST_URL)

    expect(result).toEqual({ fromBrowser: true })
    expect(mockCanAccessFs).not.toHaveBeenCalled()
    expect(mockMatch).not.toHaveBeenCalled()
    expect(mockFetch).toHaveBeenCalledWith(TEST_URL)
  })
})
