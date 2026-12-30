import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { HandoffConfig } from '../../../../lib/preview-auth/policy'

const mockHandlersGet = vi.fn()
const mockHandlersPost = vi.fn()
vi.mock('../../../../lib/auth', () => ({
  handlers: {
    GET: (req: NextRequest) => mockHandlersGet(req),
    POST: (req: NextRequest) => mockHandlersPost(req),
  },
}))

const mockRequestNeedsHandoff = vi.fn()
const mockDispatchAuthGet = vi.fn()
vi.mock('../../../../lib/preview-auth/dispatch', () => ({
  requestNeedsHandoff: (url: string) => mockRequestNeedsHandoff(url),
  dispatchAuthGet: (...args: unknown[]) => mockDispatchAuthGet(...args),
}))

const mockHandleHandoffCallback = vi.fn()
vi.mock('../../../../lib/preview-auth/flow', () => ({
  handleHandoffCallback: (args: unknown) => mockHandleHandoffCallback(args),
}))

const mockReadHandoffConfig = vi.fn()
vi.mock('../../../../lib/preview-auth/policy', () => ({
  readHandoffConfig: (env: Record<string, string | undefined>) =>
    mockReadHandoffConfig(env),
}))

const mockRandomToken = vi.fn()
vi.mock('../../../../lib/preview-auth/codec', () => ({
  randomToken: (bytes: number) => mockRandomToken(bytes),
}))

const mockReadRuntimeBindings = vi.fn()
vi.mock('../../../../lib/preview-auth/runtime', () => ({
  readRuntimeBindings: () => mockReadRuntimeBindings(),
}))

import { GET, POST } from './route'

type DispatchDeps = {
  nextAuthGet: (incoming: Request) => Promise<Response>
  handleHandoff: (incoming: Request) => Promise<Response>
}

describe('GET /api/auth/[...nextauth]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('delegates non-handoff requests directly to handlers.GET without reading runtime bindings', async () => {
    mockRequestNeedsHandoff.mockReturnValue(false)
    const expected = new Response('nextauth-ok', { status: 200 })
    mockHandlersGet.mockResolvedValue(expected)

    const request = new NextRequest('https://fgo-farming-solver.faru.jp/api/auth/session')
    const response = await GET(request)

    expect(response).toBe(expected)
    expect(mockRequestNeedsHandoff).toHaveBeenCalledWith(request.url)
    expect(mockHandlersGet).toHaveBeenCalledWith(request)
    expect(mockReadRuntimeBindings).not.toHaveBeenCalled()
    expect(mockDispatchAuthGet).not.toHaveBeenCalled()
  })

  it('dispatches preview handoff requests when requestNeedsHandoff is true', async () => {
    mockRequestNeedsHandoff.mockReturnValue(true)
    const runtimeEnv: Record<string, string | undefined> = {
      PREVIEW_AUTH_HANDOFF: '1',
    }
    const parsedConfig: HandoffConfig = {
      secret: 'handoff-key',
      subdomain: 'faruryo',
      allowedIds: new Set(['12345']),
      clientId: 'google-client-id',
      clientSecret: 'google-client-value',
      authSecret: 'auth-key',
    }
    mockReadRuntimeBindings.mockResolvedValue({ env: runtimeEnv })
    mockReadHandoffConfig.mockReturnValue(parsedConfig)
    mockRandomToken.mockReturnValue('fixed-jti-token')

    const handoffResponse = new Response(null, { status: 302 })
    mockHandleHandoffCallback.mockResolvedValue(handoffResponse)
    mockDispatchAuthGet.mockImplementation(
      async (incoming: Request, _env: unknown, deps: DispatchDeps) =>
        deps.handleHandoff(incoming),
    )

    const request = new NextRequest(
      'https://fgo-farming-solver.faru.jp/api/auth/callback/google?state=pv1.abc&code=oauth-code',
    )
    const response = await GET(request)

    expect(response).toBe(handoffResponse)
    expect(mockReadRuntimeBindings).toHaveBeenCalledTimes(1)
    expect(mockDispatchAuthGet).toHaveBeenCalledTimes(1)
    const dispatchCall = mockDispatchAuthGet.mock.calls[0] as [
      NextRequest,
      Record<string, string | undefined>,
      DispatchDeps,
    ]
    expect(dispatchCall[0]).toBe(request)
    expect(dispatchCall[1]).toBe(runtimeEnv)
    expect(typeof dispatchCall[2].nextAuthGet).toBe('function')
    expect(typeof dispatchCall[2].handleHandoff).toBe('function')

    expect(mockReadHandoffConfig).toHaveBeenCalledWith(runtimeEnv)
    expect(mockHandleHandoffCallback).toHaveBeenCalledTimes(1)
    const handoffArgs = mockHandleHandoffCallback.mock.calls[0]?.[0] as {
      state: string | null
      code: string | null
      config: HandoffConfig | null
      nowSec: number
      fetch: typeof fetch
      randomId: () => string
    }
    expect(handoffArgs.state).toBe('pv1.abc')
    expect(handoffArgs.code).toBe('oauth-code')
    expect(handoffArgs.config).toBe(parsedConfig)
    expect(typeof handoffArgs.nowSec).toBe('number')
    expect(handoffArgs.fetch).toBe(fetch)
    expect(handoffArgs.randomId()).toBe('fixed-jti-token')
    expect(mockRandomToken).toHaveBeenCalledWith(16)
  })

  it('forwards dispatchAuthGet nextAuthGet fallback callback to handlers.GET', async () => {
    mockRequestNeedsHandoff.mockReturnValue(true)
    mockReadRuntimeBindings.mockResolvedValue({ env: {} })
    const fallbackResponse = new Response('fallback-ok', { status: 200 })
    mockHandlersGet.mockResolvedValue(fallbackResponse)
    mockDispatchAuthGet.mockImplementation(
      async (incoming: Request, _env: unknown, deps: DispatchDeps) =>
        deps.nextAuthGet(incoming),
    )

    const request = new NextRequest(
      'https://fgo-farming-solver.faru.jp/api/auth/callback/google?state=pv1.abc',
    )
    const response = await GET(request)

    expect(response).toBe(fallbackResponse)
    expect(mockHandlersGet).toHaveBeenCalledWith(request)
    expect(mockHandleHandoffCallback).not.toHaveBeenCalled()
  })
})

describe('POST /api/auth/[...nextauth]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('exports handlers.POST directly', async () => {
    const expected = new Response('post-ok', { status: 200 })
    mockHandlersPost.mockResolvedValue(expected)

    const request = new NextRequest('https://fgo-farming-solver.faru.jp/api/auth/signout', {
      method: 'POST',
    })
    const response = await POST(request)

    expect(response).toBe(expected)
    expect(mockHandlersPost).toHaveBeenCalledWith(request)
  })
})
