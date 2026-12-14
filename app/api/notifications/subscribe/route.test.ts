import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockAuth = vi.fn()
vi.mock('../../../../lib/auth', () => ({
  auth: () => mockAuth(),
}))

const mockUpsertPushSubscription = vi.fn()
const mockDeletePushSubscriptionByEndpoint = vi.fn()
vi.mock('../../../../lib/db/push-subscriptions', () => ({
  upsertPushSubscription: (...args: unknown[]) =>
    mockUpsertPushSubscription(...args),
  deletePushSubscriptionByEndpoint: (...args: unknown[]) =>
    mockDeletePushSubscriptionByEndpoint(...args),
}))

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(async () => ({
    env: {
      DB: {},
      VAPID_PUBLIC_KEY: 'test-vapid-public-key',
    },
  })),
}))

import { POST } from './route'

const VALID_P256DH =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'
const VALID_AUTH = 'tBHItJI5svbpez7KI4CCXg'

const createPostRequest = (body: unknown): NextRequest =>
  new NextRequest(
    'https://fgo-farming-solver.faru.jp/api/notifications/subscribe',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  )

describe('POST /api/notifications/subscribe', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)

    const res = await POST(
      createPostRequest({
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-123',
        keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
      }),
    )

    expect(res.status).toBe(401)
    expect(mockUpsertPushSubscription).not.toHaveBeenCalled()
  })

  it.each([
    'https://fcm.googleapis.com/fcm/send/token-123',
    'https://updates.push.services.mozilla.com/wpush/v2/token-123',
    'https://web.push.apple.com/QHx0abc123',
    'https://wns2-bl2p.notify.windows.com/w/?token=abc123',
  ])(
    'returns 204 and persists valid subscription endpoint %s',
    async (endpoint) => {
      mockAuth.mockResolvedValue({ user: { id: 'user-1' } })

      const res = await POST(
        createPostRequest({
          endpoint,
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        }),
      )

      expect(res.status).toBe(204)
      expect(mockUpsertPushSubscription).toHaveBeenCalledTimes(1)
      expect(mockUpsertPushSubscription).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          userId: 'user-1',
          endpoint,
          p256dh: VALID_P256DH,
          auth: VALID_AUTH,
        }),
      )
    },
  )

  it.each([
    ['untrusted host', 'https://attacker.example.com/ssrf'],
    [
      'non-https scheme',
      ['http', '://fcm.googleapis.com/fcm/send/token-123'].join(''),
    ],
    ['custom port', 'https://fcm.googleapis.com:8443/fcm/send/token-123'],
    [
      'IPv4 metadata literal',
      `https://${[169, 254, 169, 254].join('.')}/latest/meta-data/`,
    ],
    [
      'embedded credentials',
      `https://${['user', 'secret'].join(':')}@fcm.googleapis.com/fcm/send/token-123`,
    ],
  ])(
    'returns 400 and does not persist disallowed endpoint (%s)',
    async (_label, endpoint) => {
      mockAuth.mockResolvedValue({ user: { id: 'user-1' } })

      const res = await POST(
        createPostRequest({
          endpoint,
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        }),
      )

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({
        error: 'Invalid subscription payload',
      })
      expect(mockUpsertPushSubscription).not.toHaveBeenCalled()
    },
  )

  it('returns 400 when keys are not valid base64url strings', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })

    const res = await POST(
      createPostRequest({
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-123',
        keys: { p256dh: 'not valid base64url!', auth: VALID_AUTH },
      }),
    )

    expect(res.status).toBe(400)
    expect(mockUpsertPushSubscription).not.toHaveBeenCalled()
  })
})
