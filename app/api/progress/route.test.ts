import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockAuth = vi.fn()
vi.mock('../../../lib/auth', () => ({
  auth: () => mockAuth(),
}))

const mockGetCloudflareContext = vi.fn()
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: (...args: unknown[]) => mockGetCloudflareContext(...args),
}))

const mockGetServantsList = vi.fn()
vi.mock('../../../lib/get-nice-servants', () => ({
  getServantsList: () => mockGetServantsList(),
}))

const mockBuildProgressResponse = vi.fn()
vi.mock('../../../lib/progress/summary', () => ({
  buildProgressResponse: (args: unknown) => mockBuildProgressResponse(args),
}))

const mockGetDevMockResponse = vi.fn()
vi.mock('./dev-mock', () => ({
  getDevMockResponse: () => mockGetDevMockResponse(),
}))

import { POST } from './route'

const postProgress = (body?: BodyInit | null) =>
  POST(
    new NextRequest('http://localhost/api/progress', {
      method: 'POST',
      body: body ?? undefined,
      headers: body ? { 'content-type': 'application/json' } : undefined,
    }),
  )

describe('POST /api/progress', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NODE_ENV', 'production')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns 401 when unauthenticated outside development', async () => {
    mockAuth.mockResolvedValue(null)

    const res = await postProgress(JSON.stringify({}))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(mockGetDevMockResponse).not.toHaveBeenCalled()
    expect(mockBuildProgressResponse).not.toHaveBeenCalled()
  })

  it('returns dev mock when unauthenticated in development', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    mockAuth.mockResolvedValue(null)
    const mockPayload = { periods: [], latest: null }
    mockGetDevMockResponse.mockResolvedValue(mockPayload)

    const res = await postProgress(JSON.stringify({}))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(mockPayload)
    expect(mockGetDevMockResponse).toHaveBeenCalledTimes(1)
  })

  it('returns 401 in development when unauthenticated and dev mock is unavailable', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    mockAuth.mockResolvedValue(null)
    mockGetDevMockResponse.mockResolvedValue(null)

    const res = await postProgress(JSON.stringify({}))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
  })

  it('returns 503 when D1 is unavailable outside development', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    mockGetCloudflareContext.mockResolvedValue({ env: {} })

    const res = await postProgress(JSON.stringify({}))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'D1 unavailable' })
    expect(mockBuildProgressResponse).not.toHaveBeenCalled()
  })

  it('returns 503 when getCloudflareContext throws outside development', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    mockGetCloudflareContext.mockRejectedValue(new Error('no cf context'))

    const res = await postProgress(JSON.stringify({}))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'D1 unavailable' })
    warnSpy.mockRestore()
  })

  it('falls back to dev mock when D1 is unavailable in development', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    mockGetCloudflareContext.mockResolvedValue({ env: {} })
    const mockPayload = { periods: [{ key: '1d' }] }
    mockGetDevMockResponse.mockResolvedValue(mockPayload)

    const res = await postProgress(JSON.stringify({}))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(mockPayload)
    expect(mockBuildProgressResponse).not.toHaveBeenCalled()
  })

  it('handles empty or invalid JSON bodies and calls buildProgressResponse with null current fields', async () => {
    const mockDb = { prepare: vi.fn() }
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    mockGetCloudflareContext.mockResolvedValue({ env: { DB: mockDb } })
    mockGetServantsList.mockRejectedValue(new Error('servants unavailable'))
    mockBuildProgressResponse.mockResolvedValue({ ok: true })

    for (const body of [null, '', 'not-valid-json']) {
      const res = await postProgress(body)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
    }

    expect(mockBuildProgressResponse).toHaveBeenCalledTimes(3)
    expect(mockBuildProgressResponse).toHaveBeenLastCalledWith({
      db: mockDb,
      userId: 'user-1',
      current: {
        chaldea: null,
        itemCounts: null,
        checkedQuests: null,
        totalAp: null,
      },
      servants: [],
    })
  })

  it('maps servant data and forwards current payload to buildProgressResponse', async () => {
    const mockDb = { prepare: vi.fn() }
    mockAuth.mockResolvedValue({ user: { id: 'user-42' } })
    mockGetCloudflareContext.mockResolvedValue({ env: { DB: mockDb } })
    mockGetServantsList.mockResolvedValue([
      { id: 100100, name: 'アルトリア・ペンドラゴン', rarity: 5, className: 'saber' },
      { id: 200100, name: 'エミヤ', rarity: 4, className: 'archer' },
    ])
    const expected = { summary: 'progress-ready' }
    mockBuildProgressResponse.mockResolvedValue(expected)

    const body = {
      current: {
        chaldea: { servants: {} },
        itemCounts: { '6501': 12 },
        checkedQuests: ['q-1'],
        totalAp: 360,
      },
    }

    const res = await postProgress(JSON.stringify(body))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(expected)
    expect(mockBuildProgressResponse).toHaveBeenCalledWith({
      db: mockDb,
      userId: 'user-42',
      current: {
        chaldea: { servants: {} },
        itemCounts: { '6501': 12 },
        checkedQuests: ['q-1'],
        totalAp: 360,
      },
      servants: [
        { id: 100100, name: 'アルトリア・ペンドラゴン', rarity: 5 },
        { id: 200100, name: 'エミヤ', rarity: 4 },
      ],
    })
  })
})
