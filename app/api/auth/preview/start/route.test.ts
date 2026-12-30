import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import {
  NONCE_COOKIE,
  STATE_TTL_SECONDS,
  type HandoffConfig,
} from '../../../../../lib/preview-auth/policy'

const mockReadRuntimeBindings = vi.fn()
vi.mock('../../../../../lib/preview-auth/runtime', () => ({
  readRuntimeBindings: () => mockReadRuntimeBindings(),
}))

const mockReadHandoffConfig = vi.fn()
vi.mock('../../../../../lib/preview-auth/policy', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../../lib/preview-auth/policy')>()
  return {
    ...actual,
    readHandoffConfig: (env: Record<string, string | undefined>) =>
      mockReadHandoffConfig(env),
  }
})

const mockStartPreviewAuth = vi.fn()
vi.mock('../../../../../lib/preview-auth/start', () => ({
  startPreviewAuth: (args: unknown) => mockStartPreviewAuth(args),
}))

import { GET } from './route'

describe('GET /api/auth/preview/start', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns the error status without setting NONCE_COOKIE when startPreviewAuth fails', async () => {
    const runtimeEnv: Record<string, string | undefined> = { PREVIEW_AUTH_HANDOFF: '0' }
    mockReadRuntimeBindings.mockResolvedValue({ env: runtimeEnv })
    mockReadHandoffConfig.mockReturnValue(null)
    mockStartPreviewAuth.mockResolvedValue({ error: 404 })

    const request = new NextRequest(
      'https://pr-1-fgo-farming-solver.faruryo.workers.dev/api/auth/preview/start',
      { headers: { referer: 'https://pr-1-fgo-farming-solver.faruryo.workers.dev/material' } },
    )
    const response = await GET(request)

    expect(response.status).toBe(404)
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.getSetCookie()).toEqual([])
    expect(mockReadHandoffConfig).toHaveBeenCalledWith(runtimeEnv)
    expect(mockStartPreviewAuth).toHaveBeenCalledTimes(1)
    const startArgs = mockStartPreviewAuth.mock.calls[0]?.[0] as {
      requestUrl: string
      referer: string | null
      config: HandoffConfig | null
      nowSec: number
    }
    expect(startArgs.requestUrl).toBe(request.url)
    expect(startArgs.referer).toBe(
      'https://pr-1-fgo-farming-solver.faruryo.workers.dev/material',
    )
    expect(startArgs.config).toBeNull()
    expect(typeof startArgs.nowSec).toBe('number')
  })

  it('returns a 302 redirect with secure HttpOnly NONCE_COOKIE when startPreviewAuth succeeds', async () => {
    const runtimeEnv: Record<string, string | undefined> = { PREVIEW_AUTH_HANDOFF: '1' }
    const config: HandoffConfig = {
      secret: 'handoff-key',
      subdomain: 'faruryo',
      allowedIds: new Set(['12345']),
      clientId: 'google-client-id',
      clientSecret: 'google-client-value',
      authSecret: 'auth-key',
    }
    const targetLocation = 'https://accounts.google.com/o/oauth2/v2/auth?state=pv1.signed'

    mockReadRuntimeBindings.mockResolvedValue({ env: runtimeEnv })
    mockReadHandoffConfig.mockReturnValue(config)
    mockStartPreviewAuth.mockResolvedValue({
      location: targetLocation,
      nonce: 'nonce-abc-123',
    })

    const request = new NextRequest(
      'https://pr-1-fgo-farming-solver.faruryo.workers.dev/api/auth/preview/start',
    )
    const response = await GET(request)

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(targetLocation)

    const setCookieHeader = response.headers.getSetCookie().join('; ')
    expect(setCookieHeader).toContain(`${NONCE_COOKIE}=nonce-abc-123`)
    expect(setCookieHeader).toContain('HttpOnly')
    expect(setCookieHeader).toContain('Secure')
    expect(setCookieHeader.toLowerCase()).toContain('samesite=lax')
    expect(setCookieHeader).toContain('Path=/')
    expect(setCookieHeader).toContain(`Max-Age=${STATE_TTL_SECONDS}`)
  })
})
