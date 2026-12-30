/**
 * Integration test for the atomic `notification_log` dedup insert documented in the
 * header comment of send-todo-notifications.ts. This intentionally does NOT import
 * that script: its `main()` runs unconditionally at module load (`main().catch(...)`
 * at the bottom of the file, same pattern as every other script in this directory),
 * so importing it would execute the real dispatcher (and throw on missing VAPID env
 * vars) as a side effect of loading the test file. Instead this test shells out to
 * `wrangler d1 execute --local` with the exact same SQL shape as `tryClaimNotification`
 * / `sqlStr` in send-todo-notifications.ts, against the migrated local D1 (see
 * migrations/0004_todo_notifications.sql), to verify the RETURNING-based dedup
 * behavior the dispatcher relies on.
 */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const DB_NAME = 'fgo-farming-solver-db'

// Invoke the wrangler binary directly instead of going through
// `pnpm exec wrangler`. Nearly all of the cost here is process startup, not
// SQL: measured per call, `pnpm exec` adds ~0.6s on top of wrangler's own
// ~0.6s CLI boot and ~0.3s of miniflare/workerd + SQLite (1.49s vs 0.90s).
// With two calls per test that was 3.0s of the default 5s budget before any
// CPU contention, which is what made this file time out under the parallel
// suite. Resolved from the file's own location so it does not depend on cwd.
const WRANGLER_BIN = path.resolve(__dirname, '..', 'node_modules', '.bin', 'wrangler')

// wrangler boot plus workerd spawn is ~1s idle and 3-4s when the parallel
// suite is saturating the cores; the 5s default leaves no room for that.
const D1_TIMEOUT_MS = 30_000

interface D1StatementResult<T> {
  results: T[]
  success: boolean
  meta: Record<string, unknown>
}

const sqlStr = (value: string): string => `'${value.replace(/'/g, "''")}'`

const d1ExecuteLocal = <T = Record<string, unknown>>(sql: string): D1StatementResult<T>[] => {
  const out = execFileSync(WRANGLER_BIN, ['d1', 'execute', DB_NAME, '--local', '--command', sql, '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return JSON.parse(out) as D1StatementResult<T>[]
}

const tryClaimNotification = (subscriptionId: string, notificationKey: string): boolean => {
  const [stmt] = d1ExecuteLocal<{ subscription_id: string }>(
    `INSERT INTO notification_log (subscription_id, notification_key) VALUES (${sqlStr(subscriptionId)}, ${sqlStr(notificationKey)}) ON CONFLICT(subscription_id, notification_key) DO NOTHING RETURNING subscription_id`
  )
  return stmt.results.length > 0
}

describe('notification_log dedup insert (local D1 integration)', () => {
  const insertedSubscriptionIds: string[] = []

  afterEach(() => {
    while (insertedSubscriptionIds.length > 0) {
      const id = insertedSubscriptionIds.pop()!
      d1ExecuteLocal(`DELETE FROM notification_log WHERE subscription_id = ${sqlStr(id)}`)
    }
  }, D1_TIMEOUT_MS)

  it('claims the notification on the first insert and rejects an identical second insert', () => {
    const subscriptionId = `test-sub-${randomUUID()}`
    const notificationKey = `test-key-${randomUUID()}`
    insertedSubscriptionIds.push(subscriptionId)

    expect(tryClaimNotification(subscriptionId, notificationKey)).toBe(true)
    expect(tryClaimNotification(subscriptionId, notificationKey)).toBe(false)
  }, D1_TIMEOUT_MS)

  it('treats different notification_key values for the same subscription as independent claims', () => {
    const subscriptionId = `test-sub-${randomUUID()}`
    insertedSubscriptionIds.push(subscriptionId)

    expect(tryClaimNotification(subscriptionId, `key-a-${randomUUID()}`)).toBe(true)
    expect(tryClaimNotification(subscriptionId, `key-b-${randomUUID()}`)).toBe(true)
  }, D1_TIMEOUT_MS)

  it('claims multiple pairs in one multi-row INSERT ... ON CONFLICT DO NOTHING RETURNING and returns only newly inserted rows', () => {
    const subA = `test-sub-a-${randomUUID()}`
    const subB = `test-sub-b-${randomUUID()}`
    const key1 = `key-1-${randomUUID()}`
    const key2 = `key-2-${randomUUID()}`
    insertedSubscriptionIds.push(subA, subB)

    // Pre-claim (subA, key1) so the multi-row batch exercises mixed conflict + new rows.
    expect(tryClaimNotification(subA, key1)).toBe(true)

    const [stmt] = d1ExecuteLocal<{ subscription_id: string; notification_key: string }>(
      `INSERT INTO notification_log (subscription_id, notification_key) VALUES (${sqlStr(subA)}, ${sqlStr(key1)}), (${sqlStr(subA)}, ${sqlStr(key2)}), (${sqlStr(subB)}, ${sqlStr(key1)}) ON CONFLICT(subscription_id, notification_key) DO NOTHING RETURNING subscription_id, notification_key`,
    )

    expect(stmt.results).toEqual([
      { subscription_id: subA, notification_key: key2 },
      { subscription_id: subB, notification_key: key1 },
    ])
  }, D1_TIMEOUT_MS)
})
