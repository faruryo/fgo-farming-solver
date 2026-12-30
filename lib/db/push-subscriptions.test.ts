import type { D1Database } from '@cloudflare/workers-types'
import { describe, expect, it, vi } from 'vitest'
import {
  deletePushSubscriptionByEndpoint,
  upsertPushSubscription,
} from './push-subscriptions'

const createMockD1 = () => {
  const run = vi.fn().mockResolvedValue({ success: true })
  const bind = vi.fn().mockReturnValue({ run })
  const prepare = vi.fn().mockReturnValue({ bind })
  const db = { prepare } as unknown as D1Database
  return { db, prepare, bind, run }
}

describe('lib/db/push-subscriptions', () => {
  it('upsertPushSubscription binds all 5 columns with ON CONFLICT(endpoint) DO UPDATE', async () => {
    const { db, prepare, bind, run } = createMockD1()

    await upsertPushSubscription(db, {
      id: 'sub-1',
      userId: 'user-42',
      endpoint: 'https://push.example.com/sub/1',
      p256dh: 'test-p256dh-value',
      auth: 'test-auth-value',
    })

    expect(prepare).toHaveBeenCalledTimes(1)
    const sql = prepare.mock.calls[0]?.[0] as string
    expect(sql).toContain('INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth)')
    expect(sql).toContain('ON CONFLICT(endpoint) DO UPDATE SET')
    expect(sql).toContain('user_id = excluded.user_id')
    expect(sql).toContain('p256dh = excluded.p256dh')
    expect(sql).toContain('auth = excluded.auth')

    expect(bind).toHaveBeenCalledWith(
      'sub-1',
      'user-42',
      'https://push.example.com/sub/1',
      'test-p256dh-value',
      'test-auth-value',
    )
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('deletePushSubscriptionByEndpoint scopes deletion to both endpoint and user_id', async () => {
    const { db, prepare, bind, run } = createMockD1()

    await deletePushSubscriptionByEndpoint(
      db,
      'user-42',
      'https://push.example.com/sub/1',
    )

    expect(prepare).toHaveBeenCalledWith(
      'DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?',
    )
    expect(bind).toHaveBeenCalledWith('https://push.example.com/sub/1', 'user-42')
    expect(run).toHaveBeenCalledTimes(1)
  })
})
