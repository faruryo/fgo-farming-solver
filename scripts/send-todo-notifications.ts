/**
 * デイリー/ウィークリー/イベント交換/カスタム TODO の期限間近 Web Push 通知を送る
 * GitHub Actions 毎時バッチ（.github/workflows/send-todo-notifications.yml）。
 *
 * 背景: Cloudflare Workers 無料プランは CPU 10ms 超の invocation を確率的に kill
 * するため、通知配信専用の Worker エンドポイントは設けない。本スクリプトが
 * Cloudflare D1 / KV REST API で直接読み書きし、VAPID 暗号化・送信も CPU 無制限の
 * ランナー側で完結させる（refresh-event-data.ts / run-updater.ts と同じ方針。
 * 詳細は openspec/changes/todo-management/design.md Decisions #3）。
 *
 * 判定ロジック:
 *   - 期間境界・タスクID生成は lib/todo/period.ts / lib/todo/auto-generate.ts の
 *     純粋関数をそのまま import する（クライアントと独立実装しない）。
 *   - 自動生成タスク（daily/weekly/event）は todoState に「存在しない」場合も
 *     未完了として扱う（未オープンユーザーへのリマインドが主目的）。
 *   - カスタムタスクは autoX トグルの対象外。配信可否は D1 の購読レコード存在のみで
 *     判定する（pushEnabled は端末ローカル専用キーに分離済みで KV からは参照しない。
 *     openspec/changes/push-settings-isolation）。
 *
 * 重複防止（アトミック・バッチ）:
 *   - 送信前に複数行のパラメータバインド付き
 *     `INSERT INTO notification_log (subscription_id, notification_key) VALUES (?, ?), ...
 *      ON CONFLICT(subscription_id, notification_key) DO NOTHING
 *      RETURNING subscription_id, notification_key`
 *     をバッチ実行し、RETURNING で返った（＝新規挿入できた）ペアだけ送信する。
 *
 * KV `dashboard_meta`（DashboardMeta、`.events[]` を含む）について:
 *   - `lib/get-dashboard-meta.ts` と `scripts/run-updater.ts` の双方が同一キー
 *     `dashboard_meta` を MASTER_DATA namespace 上で読み書きしている
 *     （update-master-data.yml が 30分毎に更新）。Atlas API を本スクリプトから
 *     直接叩く必要はなく、この既存キーをそのまま読めば `DashboardEvent[]` が
 *     手に入る。
 */
import { fileURLToPath } from 'node:url'

import { sendNotification, setVapidDetails, WebPushError } from 'web-push'
import type { PushSubscription, RequestOptions, SendResult } from 'web-push'

import { generateAutoTasks } from '../lib/todo/auto-generate'
import { buildEventShopTaskId } from '../lib/todo/period'
import { isValidPushEndpoint } from '../lib/todo/push-endpoint'
import type { DashboardEvent, DashboardMeta } from '../lib/master-data/types'
import type { PushSubscriptionRow, TodoSettings, TodoTask } from '../types/todo'
import { d1Query } from './d1-rest'
import type { D1Param, D1StatementResult } from './d1-rest'
import { kvGetIn, MASTER_DATA_NAMESPACE_ID } from './kv-rest'

// ── 設定 ─────────────────────────────────────────────────────────────

const CLOUD_SAVE_NAMESPACE_ID = 'c621d47e509445a3a7f713702b3cb07e'
const DASHBOARD_META_KEY = 'dashboard_meta'
const VAPID_SUBJECT = 'https://fgo-farming-solver.faru.jp'
export const SEND_NOTIFICATION_TIMEOUT_MS = 10_000
export const KV_FETCH_CONCURRENCY = 8
export const PUSH_SEND_CONCURRENCY = 10
export const D1_CLAIM_BATCH_SIZE = 40
export const D1_DELETE_BATCH_SIZE = 80

const THRESHOLD_MS: Record<TodoTask['category'], number> = {
  // デイリーは就寝前かつ実締切前(21:59 JST〜)に受け取れるよう2時間前
  // (openspec/changes/daily-boundary-midnight)
  daily: 2 * 60 * 60 * 1000,
  weekly: 12 * 60 * 60 * 1000,
  event: 24 * 60 * 60 * 1000,
  custom: 24 * 60 * 60 * 1000,
}

const DEFAULT_SETTINGS: TodoSettings = {
  autoDaily: true,
  autoWeekly: true,
  autoEvent: true,
}

const VALID_TASK_CATEGORIES = new Set<string>(['daily', 'weekly', 'event', 'custom'])

export const MAX_CUSTOM_CANDIDATES_PER_USER = 50

// ── Cloudflare D1 / KV REST ヘルパーと並行制御 ───────────────────────

export type D1QueryFn = <T = Record<string, unknown>>(
  sql: string,
  params?: readonly D1Param[],
) => Promise<D1StatementResult<T>[]>

export type KvGetFn = (namespaceId: string, key: string) => Promise<string | null>

export interface NotificationClaimPair {
  subscriptionId: string
  notificationKey: string
}

/** キー不在・一時的なエラーはいずれも null（「データ無し」として扱う）。 */
const kvGetSafe = async (
  namespaceId: string,
  key: string,
  reader: KvGetFn = kvGetIn,
): Promise<string | null> => {
  try {
    return await reader(namespaceId, key)
  } catch (e) {
    console.warn(`kv key get ${key} failed (treating as missing):`, e)
    return null
  }
}

/**
 * SQL リテラルへのシングルクォートエスケープ（'' への二重化）。
 * 本番クエリは D1 REST API のパラメータバインド（?）へ移行済みだが、
 * 既存の単体テストおよびローカル SQL ユーティリティ互換のため維持する。
 */
export const sqlStr = (value: string): string => `'${String(value).replace(/'/g, "''")}'`

const chunkArray = <T>(items: readonly T[], size: number): T[][] => {
  const chunkSize = Math.max(1, size)
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize))
  }
  return chunks
}

/** 上限付き並行度で非同期ワーカーを実行し、元の順序で結果を返す。 */
export const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  if (items.length === 0) return []
  const concurrency = Math.max(1, Math.min(limit, items.length))
  const results = new Map<number, R>()
  let nextIndex = 0

  const runWorker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex
      nextIndex += 1
      const item = items.at(currentIndex)
      if (item === undefined) break
      results.set(currentIndex, await worker(item, currentIndex))
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()))
  return items.map((_, index) => results.get(index) as R)
}

// ── D1: push_subscriptions / notification_log ────────────────────────

const fetchSubscriptions = async (queryFn: D1QueryFn = d1Query): Promise<PushSubscriptionRow[]> => {
  const [stmt] = await queryFn<PushSubscriptionRow>(
    'SELECT id, user_id, endpoint, p256dh, auth, created_at FROM push_subscriptions'
  )
  return stmt?.results ?? []
}

/**
 * notification_log へのバッチ競合検知アトミック insert。
 * D1 のバインドパラメータ上限（100）内に収まるよう batchSize（既定 40 ペア = 80 パラメータ）
 * 単位でチャンク実行し、RETURNING で返った新規挿入ペアのみを返す。
 */
export const tryClaimNotifications = async (
  pairs: readonly NotificationClaimPair[],
  queryFn: D1QueryFn = d1Query,
  batchSize: number = D1_CLAIM_BATCH_SIZE,
): Promise<Map<string, Set<string>>> => {
  const claimed = new Map<string, Set<string>>()
  if (pairs.length === 0) return claimed

  for (const chunk of chunkArray(pairs, batchSize)) {
    const placeholders = chunk.map(() => '(?, ?)').join(', ')
    const params = chunk.flatMap((pair) => [pair.subscriptionId, pair.notificationKey])
    const [stmt] = await queryFn<{ subscription_id: string; notification_key: string }>(
      `INSERT INTO notification_log (subscription_id, notification_key) VALUES ${placeholders} ON CONFLICT(subscription_id, notification_key) DO NOTHING RETURNING subscription_id, notification_key`,
      params,
    )
    for (const row of stmt?.results ?? []) {
      let keys = claimed.get(row.subscription_id)
      if (!keys) {
        keys = new Set<string>()
        claimed.set(row.subscription_id, keys)
      }
      keys.add(row.notification_key)
    }
  }

  return claimed
}

/**
 * 410/404 で失効した購読をバッチ削除する。
 * FK 制約が無いため push_subscriptions と notification_log の両方を明示削除する（design.md Decisions #1/#3）。
 */
export const deleteExpiredSubscriptions = async (
  subscriptionIds: readonly string[],
  queryFn: D1QueryFn = d1Query,
  batchSize: number = D1_DELETE_BATCH_SIZE,
): Promise<number> => {
  const uniqueIds = [...new Set(subscriptionIds)]
  if (uniqueIds.length === 0) return 0

  for (const chunk of chunkArray(uniqueIds, batchSize)) {
    const placeholders = chunk.map(() => '?').join(', ')
    await queryFn(`DELETE FROM push_subscriptions WHERE id IN (${placeholders})`, chunk)
    await queryFn(`DELETE FROM notification_log WHERE subscription_id IN (${placeholders})`, chunk)
  }

  return uniqueIds.length
}

// ── KV: dashboard_meta / cloud:<userId> ──────────────────────────────

const fetchEvents = async (kvGet: KvGetFn = kvGetIn): Promise<DashboardEvent[]> => {
  const raw = await kvGetSafe(MASTER_DATA_NAMESPACE_ID, DASHBOARD_META_KEY, kvGet)
  if (raw === null) return []
  try {
    const meta = JSON.parse(raw) as DashboardMeta
    return meta.events ?? []
  } catch (e) {
    console.warn('dashboard_meta KV value is not valid JSON; treating as no events:', e)
    return []
  }
}

interface UserTodoData {
  settings: TodoSettings
  tasks: TodoTask[]
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const isValidTodoTask = (value: unknown): value is TodoTask => {
  if (!isPlainObject(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.title === 'string' &&
    typeof value.category === 'string' &&
    VALID_TASK_CATEGORIES.has(value.category) &&
    typeof value.deadline === 'string' &&
    typeof value.completed === 'boolean' &&
    (value.completedAt === undefined || typeof value.completedAt === 'string')
  )
}

const parseTodoSettings = (rawSettings: unknown, userId: string): TodoSettings => {
  if (typeof rawSettings !== 'string') return DEFAULT_SETTINGS
  try {
    const parsed: unknown = JSON.parse(rawSettings)
    if (!isPlainObject(parsed)) {
      console.warn(`cloud:${userId} todoSettings is not a plain object; using defaults`)
      return DEFAULT_SETTINGS
    }
    return {
      autoDaily: typeof parsed.autoDaily === 'boolean' ? parsed.autoDaily : DEFAULT_SETTINGS.autoDaily,
      autoWeekly: typeof parsed.autoWeekly === 'boolean' ? parsed.autoWeekly : DEFAULT_SETTINGS.autoWeekly,
      autoEvent: typeof parsed.autoEvent === 'boolean' ? parsed.autoEvent : DEFAULT_SETTINGS.autoEvent,
    }
  } catch (e) {
    console.warn(`cloud:${userId} todoSettings malformed; using defaults:`, e)
    return DEFAULT_SETTINGS
  }
}

const parseTodoTasks = (rawState: unknown, userId: string): TodoTask[] => {
  if (typeof rawState !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(rawState)
    if (!Array.isArray(parsed)) {
      console.warn(`cloud:${userId} todoState is not an array; treating as empty`)
      return []
    }
    const validTasks = parsed.filter(isValidTodoTask)
    const droppedCount = parsed.length - validTasks.length
    if (droppedCount > 0) {
      console.warn(`cloud:${userId} dropped ${droppedCount} invalid todoState entry(ies)`)
    }
    return validTasks
  } catch (e) {
    console.warn(`cloud:${userId} todoState malformed; treating as empty:`, e)
    return []
  }
}

/**
 * cloud:<userId> の生 JSON を解釈し、設定とタスク一覧を取り出す。
 * 欠落・破損はいずれも安全側（未同期扱い＝デフォルト設定 / 空タスク）に倒す。
 */
export const parseUserTodoData = (raw: string | null, userId: string): UserTodoData => {
  if (raw === null) return { settings: DEFAULT_SETTINGS, tasks: [] }

  let storage: Record<string, unknown>
  try {
    const envelope: unknown = JSON.parse(raw)
    storage = isPlainObject(envelope) && isPlainObject(envelope.storage) ? envelope.storage : {}
  } catch (e) {
    console.warn(`cloud:${userId} is not valid JSON; treating as no data:`, e)
    return { settings: DEFAULT_SETTINGS, tasks: [] }
  }

  return {
    settings: parseTodoSettings(storage.todoSettings, userId),
    tasks: parseTodoTasks(storage.todoState, userId),
  }
}

const fetchUserTodoData = async (
  userId: string,
  kvGet: KvGetFn = kvGetIn,
): Promise<UserTodoData> => {
  const raw = await kvGetSafe(CLOUD_SAVE_NAMESPACE_ID, `cloud:${userId}`, kvGet)
  return parseUserTodoData(raw, userId)
}

/**
 * 複数購読に跨る user_id を重複排除し、cloud:<userId> を上限付き並行度で1回ずつ取得する。
 */
export const fetchUserTodoDataMap = async (
  userIds: readonly string[],
  kvGet: KvGetFn = kvGetIn,
  concurrency: number = KV_FETCH_CONCURRENCY,
): Promise<Map<string, UserTodoData>> => {
  const uniqueUserIds = [...new Set(userIds)]
  const entries = await mapWithConcurrency(uniqueUserIds, concurrency, async (userId) => {
    const data = await fetchUserTodoData(userId, kvGet)
    return [userId, data] as const
  })
  return new Map(entries)
}

// ── 通知対象判定 ──────────────────────────────────────────────────────

/**
 * 閾値到達（dueAt = deadline - threshold）から期限までを対象とする窓判定。
 *
 * 理由:
 *   - GitHub Actions の schedule 実行は遅延・欠落が常態（実測で実行間隔
 *     1.5〜3.5時間）であり、「毎時必ず1回実行される」前提のワンショット窓
 *     （dueAt から1時間だけ）は、その1時間にバッチが1回も走らないと通知が
 *     永久に飛ばないという欠陥があった（design.md 参照。weekly 通知は実績
 *     ゼロだった）。
 *   - 窓を [dueAt, deadline) まで拡張することで、バッチがいつ実行されても
 *     期限前である限り必ず対象になる。
 *   - 同一タスクへの重複送信は、この窓の広さではなく送信直前の
 *     notification_log へのアトミックな INSERT ... ON CONFLICT DO NOTHING
 *     RETURNING（tryClaimNotification）が防ぐ。窓を広げても送信は
 *     notification_key ごとに最大1回のまま。
 *   - 上限を deadline に取ることで、期限超過後（もう間に合わない）の通知は
 *     送らない。
 */
export const isDueForNotification = (deadlineMs: number, thresholdMs: number, nowMs: number): boolean => {
  const dueAt = deadlineMs - thresholdMs
  return nowMs >= dueAt && nowMs < deadlineMs
}

interface NotificationCandidate {
  notificationKey: string
  title: string
}

export const buildCandidates = (params: {
  nowMs: number
  settings: TodoSettings
  tasks: TodoTask[]
  events: DashboardEvent[]
}): NotificationCandidate[] => {
  const { nowMs, settings, tasks, events } = params
  const candidates: NotificationCandidate[] = []
  const validTasks = tasks.filter(isValidTodoTask)

  const existingById = new Map(validTasks.map((t) => [t.id, t]))
  // todoState に存在しない自動生成タスクも未完了とみなす（design.md「未生成＝未完了」）。
  const isIncomplete = (id: string): boolean => {
    const existing = existingById.get(id)
    return existing === undefined || !existing.completed
  }

  const eventNameByTaskId = new Map(events.map((e) => [buildEventShopTaskId(e.id), e.name]))

  // 5.1: 自動生成カテゴリ(daily/weekly/event)は generateAutoTasks で独立に期待
  // タスクを再計算する（クライアントとロジックを共有し、サーバー側で再実装しない）。
  const autoTasks = generateAutoTasks({ now: nowMs, settings, events })
  for (const task of autoTasks) {
    if (!isIncomplete(task.id)) continue
    const deadlineMs = new Date(task.deadline).getTime()
    if (!isDueForNotification(deadlineMs, THRESHOLD_MS[task.category], nowMs)) continue

    const title =
      task.category === 'daily'
        ? 'デイリーミッションの期限が近づいています！'
        : task.category === 'weekly'
          ? 'ウィークリーミッションの期限が近づいています！'
          : `${eventNameByTaskId.get(task.id) ?? task.title} の交換期限が近づいています！`
    candidates.push({ notificationKey: task.id, title })
  }

  // カスタムタスクは autoX トグルの対象外。D1 に購読レコードがあること自体が配信条件。
  let customCandidateCount = 0
  for (const task of validTasks) {
    if (task.category !== 'custom' || task.completed) continue
    const deadlineMs = new Date(task.deadline).getTime()
    if (!isDueForNotification(deadlineMs, THRESHOLD_MS.custom, nowMs)) continue
    if (customCandidateCount >= MAX_CUSTOM_CANDIDATES_PER_USER) {
      console.warn(`Custom notification candidate limit (${MAX_CUSTOM_CANDIDATES_PER_USER}) reached; skipping remaining`)
      break
    }
    customCandidateCount++
    candidates.push({ notificationKey: task.id, title: `${task.title} の期限が近づいています！` })
  }

  return candidates
}

export type SendNotificationFn = (
  subscription: PushSubscription,
  payload?: string | Buffer | null,
  options?: RequestOptions
) => Promise<SendResult>

/**
 * 送信直前の多層防御として endpoint を再検証し、タイムアウト付きで Web Push を送る。
 * 不正なレガシー行に対してはネットワーク通信を行わず false を返してスキップする。
 */
export const sendValidatedNotification = async (
  sub: Pick<PushSubscriptionRow, 'endpoint' | 'p256dh' | 'auth'>,
  payload: string,
  sender: SendNotificationFn = sendNotification
): Promise<boolean> => {
  if (!isValidPushEndpoint(sub.endpoint)) {
    return false
  }
  const canonicalEndpoint = new URL(sub.endpoint).href
  await sender(
    { endpoint: canonicalEndpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
    payload,
    { timeout: SEND_NOTIFICATION_TIMEOUT_MS }
  )
  return true
}

// ── メイン ────────────────────────────────────────────────────────────

export interface SubscriptionProcessCounts {
  sentCount: number
  expiredCleanedCount: number
  failedCount: number
}

interface SubscriptionDispatchResult {
  sentCount: number
  expired: boolean
  failedCount: number
}

const dispatchSubscriptionCandidates = async (
  sub: PushSubscriptionRow,
  candidates: readonly NotificationCandidate[],
  claimedKeys: Set<string> | undefined,
  sender: SendNotificationFn,
): Promise<SubscriptionDispatchResult> => {
  let sentCount = 0
  let failedCount = 0

  for (const candidate of candidates) {
    if (!claimedKeys?.has(candidate.notificationKey)) {
      console.log(`Skip (already sent) key=${candidate.notificationKey} sub=${sub.id}`)
      continue
    }
    claimedKeys.delete(candidate.notificationKey)

    try {
      const sent = await sendValidatedNotification(
        sub,
        JSON.stringify({ title: candidate.title, body: '', url: '/' }),
        sender,
      )
      if (!sent) {
        console.warn(`Skip invalid push endpoint for sub=${sub.id}`)
        break
      }
      sentCount++
      console.log(`Sent key=${candidate.notificationKey} sub=${sub.id}`)
    } catch (e) {
      const statusCode = e instanceof WebPushError ? e.statusCode : undefined
      if (statusCode === 404 || statusCode === 410) {
        console.log(`Subscription ${sub.id} expired (status ${statusCode}); scheduling subscription + log cleanup`)
        return { sentCount, expired: true, failedCount }
      }
      failedCount++
      console.error(`Failed to send key=${candidate.notificationKey} sub=${sub.id}:`, e)
    }
  }

  return { sentCount, expired: false, failedCount }
}

export const processSubscriptions = async (
  subscriptions: PushSubscriptionRow[],
  processOne: (sub: PushSubscriptionRow) => Promise<SubscriptionProcessCounts>,
  concurrency: number = PUSH_SEND_CONCURRENCY,
): Promise<SubscriptionProcessCounts> => {
  let sentCount = 0
  let expiredCleanedCount = 0
  let failedCount = 0

  await mapWithConcurrency(subscriptions, concurrency, async (sub) => {
    try {
      const result = await processOne(sub)
      sentCount += result.sentCount
      expiredCleanedCount += result.expiredCleanedCount
      failedCount += result.failedCount
    } catch (e) {
      failedCount++
      console.error(`Failed to process subscription sub=${sub.id}:`, e)
    }
  })

  return { sentCount, expiredCleanedCount, failedCount }
}

export interface NotificationDispatcherDeps {
  d1Query?: D1QueryFn
  kvGet?: KvGetFn
  sendNotification?: SendNotificationFn
  nowMs?: number
  kvConcurrency?: number
  pushConcurrency?: number
  claimBatchSize?: number
  deleteBatchSize?: number
}

export interface DispatchSummary extends SubscriptionProcessCounts {
  subscriptionCount: number
  skippedInvalidCount: number
}

const partitionValidSubscriptions = (
  subscriptions: readonly PushSubscriptionRow[],
): { validSubscriptions: PushSubscriptionRow[]; skippedInvalidCount: number } => {
  const validSubscriptions: PushSubscriptionRow[] = []
  let skippedInvalidCount = 0
  for (const sub of subscriptions) {
    if (!isValidPushEndpoint(sub.endpoint)) {
      console.warn(`Skip invalid push endpoint for sub=${sub.id}`)
      skippedInvalidCount++
      continue
    }
    validSubscriptions.push(sub)
  }
  return { validSubscriptions, skippedInvalidCount }
}

const buildClaimPlan = (
  validSubscriptions: readonly PushSubscriptionRow[],
  userTodoDataMap: ReadonlyMap<string, UserTodoData>,
  nowMs: number,
  events: DashboardEvent[],
): {
  candidatesByUser: Map<string, NotificationCandidate[]>
  claimPairs: NotificationClaimPair[]
} => {
  const candidatesByUser = new Map<string, NotificationCandidate[]>()
  for (const [userId, data] of userTodoDataMap) {
    candidatesByUser.set(
      userId,
      buildCandidates({ nowMs, settings: data.settings, tasks: data.tasks, events }),
    )
  }

  const claimPairs: NotificationClaimPair[] = []
  for (const sub of validSubscriptions) {
    const candidates = candidatesByUser.get(sub.user_id) ?? []
    for (const candidate of candidates) {
      claimPairs.push({ subscriptionId: sub.id, notificationKey: candidate.notificationKey })
    }
  }

  return { candidatesByUser, claimPairs }
}

export const runNotificationDispatch = async (
  deps: NotificationDispatcherDeps = {},
): Promise<DispatchSummary> => {
  const queryFn = deps.d1Query ?? d1Query
  const kvGet = deps.kvGet ?? kvGetIn
  const sender = deps.sendNotification ?? sendNotification
  const nowMs = deps.nowMs ?? Date.now()
  const kvConcurrency = deps.kvConcurrency ?? KV_FETCH_CONCURRENCY
  const pushConcurrency = deps.pushConcurrency ?? PUSH_SEND_CONCURRENCY
  const claimBatchSize = deps.claimBatchSize ?? D1_CLAIM_BATCH_SIZE
  const deleteBatchSize = deps.deleteBatchSize ?? D1_DELETE_BATCH_SIZE

  const subscriptions = await fetchSubscriptions(queryFn)
  console.log(`Fetched ${subscriptions.length} push subscription(s)`)
  if (subscriptions.length === 0) {
    console.log('No subscriptions; nothing to do.')
    return { subscriptionCount: 0, sentCount: 0, expiredCleanedCount: 0, skippedInvalidCount: 0, failedCount: 0 }
  }

  // event_data のイベント一覧はユーザー間で共有なので1回だけ取得する。
  const events = await fetchEvents(kvGet)
  console.log(`Fetched ${events.length} dashboard event(s) for event-shop deadline checks`)

  const { validSubscriptions, skippedInvalidCount } = partitionValidSubscriptions(subscriptions)
  if (validSubscriptions.length === 0) {
    return { subscriptionCount: subscriptions.length, sentCount: 0, expiredCleanedCount: 0, skippedInvalidCount, failedCount: 0 }
  }

  const userTodoDataMap = await fetchUserTodoDataMap(
    validSubscriptions.map((sub) => sub.user_id),
    kvGet,
    kvConcurrency,
  )
  const { candidatesByUser, claimPairs } = buildClaimPlan(validSubscriptions, userTodoDataMap, nowMs, events)
  const claimedBySub = await tryClaimNotifications(claimPairs, queryFn, claimBatchSize)
  const expiredSubscriptionIds: string[] = []

  const { sentCount, failedCount } = await processSubscriptions(
    validSubscriptions,
    async (sub) => {
      const candidates = candidatesByUser.get(sub.user_id) ?? []
      const result = await dispatchSubscriptionCandidates(sub, candidates, claimedBySub.get(sub.id), sender)
      if (result.expired) expiredSubscriptionIds.push(sub.id)
      return { sentCount: result.sentCount, expiredCleanedCount: 0, failedCount: result.failedCount }
    },
    pushConcurrency,
  )

  const expiredCleanedCount = await deleteExpiredSubscriptions(expiredSubscriptionIds, queryFn, deleteBatchSize)
  return { subscriptionCount: subscriptions.length, sentCount, expiredCleanedCount, skippedInvalidCount, failedCount }
}

async function main() {
  const nowMs = Date.now()
  console.log(`[send-todo-notifications] start nowMs=${nowMs} (${new Date(nowMs).toISOString()})`)

  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY
  if (!vapidPublicKey || !vapidPrivateKey) {
    throw new Error('VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY must be set (GitHub Secrets in CI, .env.local locally)')
  }
  setVapidDetails(VAPID_SUBJECT, vapidPublicKey, vapidPrivateKey)

  const summary = await runNotificationDispatch({ nowMs })

  console.log(
    `[send-todo-notifications] done. subscriptions=${summary.subscriptionCount} sent=${summary.sentCount} ` +
      `expiredCleaned=${summary.expiredCleanedCount} skippedInvalid=${summary.skippedInvalidCount} failed=${summary.failedCount}`
  )
}

// main() は module load 時に無条件実行されるため、テストからこのファイルの
// export（isDueForNotification / buildCandidates）を安全に import できるよう、
// スクリプトとして直接実行された（tsx scripts/send-todo-notifications.ts）場合
// にのみ起動する。
const isMainModule = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]
if (isMainModule) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
