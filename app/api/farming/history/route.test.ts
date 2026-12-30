import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockAuth = vi.fn()
vi.mock('../../../../lib/auth', () => ({
  auth: () => mockAuth(),
}))

const mockGetCloudflareContext = vi.fn()
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: (...args: unknown[]) => mockGetCloudflareContext(...args),
}))

const mockReadJson = vi.fn()
vi.mock('../../../../lib/read-json', () => ({
  readJson: (filePath: string) => mockReadJson(filePath),
}))

import { GET } from './route'

describe('GET /api/farming/history', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NODE_ENV', 'production')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns mocks/history.json in development without calling auth or D1', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const mockHistory = [{ id: 'mock-1', total_ap: 120 }]
    mockReadJson.mockResolvedValue(mockHistory)

    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(mockHistory)
    expect(mockReadJson).toHaveBeenCalledWith(path.resolve('mocks', 'history.json'))
    expect(mockAuth).not.toHaveBeenCalled()
    expect(mockGetCloudflareContext).not.toHaveBeenCalled()
  })

  it('returns 401 when unauthenticated outside development', async () => {
    mockAuth.mockResolvedValue(null)

    const res = await GET()
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(mockGetCloudflareContext).not.toHaveBeenCalled()
  })

  it('returns 500 when D1 binding is missing', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    mockGetCloudflareContext.mockResolvedValue({ env: {} })

    const res = await GET()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Database not available' })
  })

  it('queries farming_results scoped by session.user.id and returns rows', async () => {
    const rows = [
      { id: 'res-1', objective: 'ap', total_ap: 200, total_lap: 10 },
      { id: 'res-2', objective: 'lap', total_ap: 240, total_lap: 8 },
    ]
    const all = vi.fn().mockResolvedValue({ results: rows })
    const bind = vi.fn().mockReturnValue({ all })
    const prepare = vi.fn().mockReturnValue({ bind })

    mockAuth.mockResolvedValue({ user: { id: 'user-99' } })
    mockGetCloudflareContext.mockResolvedValue({ env: { DB: { prepare } } })

    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(rows)
    expect(prepare).toHaveBeenCalledWith(
      expect.stringContaining('FROM farming_results WHERE user_id = ? AND deleted_at IS NULL'),
    )
    expect(bind).toHaveBeenCalledWith('user-99')
    expect(all).toHaveBeenCalledTimes(1)
  })

  it('returns 500 when the D1 query throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const all = vi.fn().mockRejectedValue(new Error('D1 query error'))
    const bind = vi.fn().mockReturnValue({ all })
    const prepare = vi.fn().mockReturnValue({ bind })

    mockAuth.mockResolvedValue({ user: { id: 'user-99' } })
    mockGetCloudflareContext.mockResolvedValue({ env: { DB: { prepare } } })

    const res = await GET()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Internal Server Error' })
    errorSpy.mockRestore()
  })
})
