import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebPushError } from 'web-push'

import type { PushSubscriptionRow, TodoTask } from '../types/todo'
import { D1_DATABASE_ID } from './d1-rest'
import type { D1Param, D1StatementResult } from './d1-rest'
import {
  D1_CLAIM_BATCH_SIZE,
  deleteExpiredSubscriptions,
  fetchUserTodoDataMap,
  runNotificationDispatch,
  tryClaimNotifications,
} from './send-todo-notifications'
import type { D1QueryFn, KvGetFn, SendNotificationFn } from './send-todo-notifications'

const NOW_MS = Date.parse('2026-07-11T06:00:00.000Z')
const DUE_DEADLINE = '2026-07-11T12:00:00.000Z'

const makeSub = (id: string, userId: string, endpoint?: string): PushSubscriptionRow => ({
  id,
  user_id: userId,
  endpoint: endpoint ?? `https://fcm.googleapis.com/fcm/send/${id}`,
  p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
  auth: 'test-push-auth-0000000',
  created_at: '2026-07-01T00:00:00.000Z',
})

const makeCloudPayload = (tasks: TodoTask[]): string =>
  JSON.stringify({
    storage: {
      todoSettings: JSON.stringify({ autoDaily: false, autoWeekly: false, autoEvent: false }),
      todoState: JSON.stringify(tasks),
    },
  })

const makeCustomTask = (id: string, title: string): TodoTask => ({
  id,
  title,
  category: 'custom',
  deadline: DUE_DEADLINE,
  completed: false,
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('send-todo-notifications REST migration regression guards', () => {
  it('does not use execFileSync or runWrangler in send-todo-notifications.ts', () => {
    const source = readFileSync('scripts/send-todo-notifications.ts', 'utf8')
    expect(source).not.toMatch(/\bexecFileSync\b/)
    expect(source).not.toMatch(/\brunWrangler\b/)
    expect(source).not.toContain('node:child_process')
  })

  it('deduplicates KV reads per unique user_id and bounds concurrency', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const fetchedKeys: string[] = []

    const kvGet: KvGetFn = async (_ns, key) => {
      fetchedKeys.push(key)
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await Promise.resolve()
      inFlight -= 1
      return makeCloudPayload([makeCustomTask(`task-${key}`, 'Task')])
    }

    const userIds = [
      'user-1',
      'user-1',
      'user-2',
      'user-1',
      'user-3',
      'user-4',
      'user-2',
      'user-5',
      'user-6',
    ]

    const result = await fetchUserTodoDataMap(userIds, kvGet, 3)

    expect(result.size).toBe(6)
    expect(fetchedKeys).toHaveLength(6)
    expect(new Set(fetchedKeys)).toEqual(
      new Set(['cloud:user-1', 'cloud:user-2', 'cloud:user-3', 'cloud:user-4', 'cloud:user-5', 'cloud:user-6']),
    )
    expect(maxInFlight).toBeLessThanOrEqual(3)
    expect(maxInFlight).toBeGreaterThan(1)
  })

  it('falls back to default settings and empty tasks when KV read throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const kvGet: KvGetFn = async (_ns, key) => {
      if (key === 'cloud:user-err') throw new Error('KV 503')
      return makeCloudPayload([makeCustomTask('t1', 'OK')])
    }

    const result = await fetchUserTodoDataMap(['user-err', 'user-ok'], kvGet, 2)

    expect(result.get('user-err')).toEqual({
      settings: { autoDaily: true, autoWeekly: true, autoEvent: true },
      tasks: [],
    })
    expect(result.get('user-ok')?.tasks).toHaveLength(1)
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('cloud:user-err'), expect.any(Error))
  })

  it('batches notification_log claims in chunks instead of one query per candidate', async () => {
    const pairs = Array.from({ length: 85 }, (_, i) => ({
      subscriptionId: `sub-${Math.floor(i / 2)}`,
      notificationKey: `key-${i}`,
    }))

    const queries: Array<{ sql: string; params: readonly D1Param[] | undefined }> = []
    const queryFn: D1QueryFn = async <T = Record<string, unknown>>(
      sql: string,
      params?: readonly D1Param[],
    ): Promise<D1StatementResult<T>[]> => {
      queries.push({ sql, params })
      const rows: Array<{ subscription_id: string; notification_key: string }> = []
      const list = params ?? []
      for (let i = 0; i < list.length; i += 2) {
        const subId = String(list.at(i))
        const key = String(list.at(i + 1))
        // Simulate every 5th pair already claimed.
        if (Number(key.replace('key-', '')) % 5 !== 0) {
          rows.push({ subscription_id: subId, notification_key: key })
        }
      }
      return [{ results: rows as T[], success: true, meta: {} }]
    }

    const claimed = await tryClaimNotifications(pairs, queryFn, D1_CLAIM_BATCH_SIZE)

    expect(D1_CLAIM_BATCH_SIZE).toBe(40)
    // 85 pairs / 40 per batch = 3 queries (40, 40, 5), never 85 queries.
    expect(queries).toHaveLength(3)
    expect(queries[0]?.params).toHaveLength(80)
    expect(queries[1]?.params).toHaveLength(80)
    expect(queries[2]?.params).toHaveLength(10)
    expect(queries[0]?.sql).toContain('ON CONFLICT(subscription_id, notification_key) DO NOTHING RETURNING subscription_id, notification_key')

    // 85 - 17 skipped (indices 0, 5, ..., 80) = 68 claimed.
    let totalClaimed = 0
    for (const set of claimed.values()) totalClaimed += set.size
    expect(totalClaimed).toBe(68)
    expect(claimed.get('sub-0')?.has('key-0')).toBe(false)
    expect(claimed.get('sub-0')?.has('key-1')).toBe(true)
  })

  it('deletes expired subscriptions in batched parameterized statements from both tables', async () => {
    const queries: Array<{ sql: string; params: readonly D1Param[] | undefined }> = []
    const queryFn: D1QueryFn = async <T = Record<string, unknown>>(
      sql: string,
      params?: readonly D1Param[],
    ): Promise<D1StatementResult<T>[]> => {
      queries.push({ sql, params })
      return [{ results: [] as T[], success: true, meta: {} }]
    }

    const deletedCount = await deleteExpiredSubscriptions(['sub-1', 'sub-2', 'sub-1', 'sub-3'], queryFn, 2)

    expect(deletedCount).toBe(3)
    // 2 chunks (['sub-1', 'sub-2'], ['sub-3']) x 2 tables = 4 queries.
    expect(queries).toEqual([
      { sql: 'DELETE FROM push_subscriptions WHERE id IN (?, ?)', params: ['sub-1', 'sub-2'] },
      { sql: 'DELETE FROM notification_log WHERE subscription_id IN (?, ?)', params: ['sub-1', 'sub-2'] },
      { sql: 'DELETE FROM push_subscriptions WHERE id IN (?)', params: ['sub-3'] },
      { sql: 'DELETE FROM notification_log WHERE subscription_id IN (?)', params: ['sub-3'] },
    ])
  })

  it('runs full REST dispatch via fetch: deduplicates KV, skips claimed pairs, and short-circuits + deletes 404/410 subscriptions', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acc-test')
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token-test')
    vi.stubEnv('DRY_RUN', '')

    const subscriptions: PushSubscriptionRow[] = [
      makeSub('sub-1a', 'user-1'),
      makeSub('sub-1b', 'user-1'), // Same user_id as sub-1a
      makeSub('sub-expired-410', 'user-2'),
      makeSub('sub-expired-404', 'user-3'),
      makeSub('sub-invalid', 'user-invalid', 'https://attacker.example.com/ssrf'),
    ]

    const kvData = new Map<string, string>([
      ['dashboard_meta', JSON.stringify({ events: [] })],
      [
        'cloud:user-1',
        makeCloudPayload([makeCustomTask('k1', 'Task 1'), makeCustomTask('k2', 'Task 2')]),
      ],
      [
        'cloud:user-2',
        makeCloudPayload([makeCustomTask('k-exp-1', 'Exp 1'), makeCustomTask('k-exp-2', 'Exp 2')]),
      ],
      ['cloud:user-3', makeCloudPayload([makeCustomTask('k-404-1', '404 Task')])],
    ])

    // Pre-populate notification_log with (sub-1a, k1) already sent.
    const notificationLog = new Set<string>(['sub-1a::k1'])
    const deletedFromSubs: string[] = []
    const deletedFromLog: string[] = []
    const kvReadKeys: string[] = []
    let d1QueryCount = 0

    const handleD1Request = (rawBody: string): Response => {
      d1QueryCount += 1
      const body = JSON.parse(rawBody) as { sql: string; params?: string[] }

      if (body.sql.startsWith('SELECT id, user_id')) {
        return new Response(
          JSON.stringify({ success: true, result: [{ results: subscriptions, success: true, meta: {} }] }),
          { status: 200 },
        )
      }

      if (body.sql.startsWith('INSERT INTO notification_log')) {
        const inserted: Array<{ subscription_id: string; notification_key: string }> = []
        const params = body.params ?? []
        for (let i = 0; i < params.length; i += 2) {
          const subId = params.at(i) ?? ''
          const key = params.at(i + 1) ?? ''
          const composite = `${subId}::${key}`
          if (!notificationLog.has(composite)) {
            notificationLog.add(composite)
            inserted.push({ subscription_id: subId, notification_key: key })
          }
        }
        return new Response(
          JSON.stringify({ success: true, result: [{ results: inserted, success: true, meta: {} }] }),
          { status: 200 },
        )
      }

      if (body.sql.startsWith('DELETE FROM push_subscriptions')) {
        deletedFromSubs.push(...(body.params ?? []))
      } else if (body.sql.startsWith('DELETE FROM notification_log')) {
        deletedFromLog.push(...(body.params ?? []))
      }
      return new Response(
        JSON.stringify({ success: true, result: [{ results: [], success: true, meta: {} }] }),
        { status: 200 },
      )
    }

    const extractUrl = (input: string | URL | Request): string => {
      if (typeof input === 'string') return input
      if (input instanceof URL) return input.href
      return input.url
    }

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = extractUrl(input)

      if (url.includes(`/d1/database/${D1_DATABASE_ID}/query`)) {
        const rawBody = typeof init?.body === 'string' ? init.body : '{}'
        return handleD1Request(rawBody)
      }

      if (url.includes('/storage/kv/namespaces/')) {
        const encodedKey = url.split('/values/')[1] ?? ''
        const key = decodeURIComponent(encodedKey)
        kvReadKeys.push(key)
        const val = kvData.get(key)
        return val === undefined ? new Response('', { status: 404 }) : new Response(val, { status: 200 })
      }

      throw new Error(`Unexpected fetch URL: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const sentByEndpoint: Array<{ endpoint: string; title: string }> = []
    const mockSender: SendNotificationFn = async (sub, payload) => {
      const parsed = JSON.parse(String(payload)) as { title: string }
      sentByEndpoint.push({ endpoint: sub.endpoint, title: parsed.title })
      if (sub.endpoint.endsWith('/sub-expired-410')) {
        throw new WebPushError('Gone', 410, {}, '', sub.endpoint)
      }
      if (sub.endpoint.endsWith('/sub-expired-404')) {
        throw new WebPushError('Not Found', 404, {}, '', sub.endpoint)
      }
      return { statusCode: 201, body: '', headers: {} }
    }

    const summary = await runNotificationDispatch({
      nowMs: NOW_MS,
      sendNotification: mockSender,
    })

    // KV reads: dashboard_meta + 3 unique valid users (user-1 read once, user-invalid skipped).
    expect(kvReadKeys).toEqual(['dashboard_meta', 'cloud:user-1', 'cloud:user-2', 'cloud:user-3'])

    // D1 queries: 1 SELECT + 1 batched INSERT + 2 batched DELETEs = 4 total.
    expect(d1QueryCount).toBe(4)

    // sub-1a had k1 pre-claimed, so only k2 sent; sub-1b got both k1 and k2.
    expect(sentByEndpoint.filter((s) => s.endpoint.endsWith('/sub-1a'))).toHaveLength(1)
    expect(sentByEndpoint.filter((s) => s.endpoint.endsWith('/sub-1b'))).toHaveLength(2)

    // sub-expired-410 had 2 candidates, but short-circuited after the 1st 410 error.
    expect(sentByEndpoint.filter((s) => s.endpoint.endsWith('/sub-expired-410'))).toHaveLength(1)
    expect(sentByEndpoint.filter((s) => s.endpoint.endsWith('/sub-expired-404'))).toHaveLength(1)

    // Both expired subscriptions deleted from both tables.
    expect(new Set(deletedFromSubs)).toEqual(new Set(['sub-expired-410', 'sub-expired-404']))
    expect(new Set(deletedFromLog)).toEqual(new Set(['sub-expired-410', 'sub-expired-404']))

    expect(summary).toEqual({
      subscriptionCount: 5,
      sentCount: 3,
      expiredCleanedCount: 2,
      skippedInvalidCount: 1,
      failedCount: 0,
    })
  })
})
