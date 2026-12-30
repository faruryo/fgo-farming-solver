import { NextRequest } from 'next/server'
import { getDrops } from '../../../lib/get-drops'
import { MAX_ITEM_COUNT, solveBoth } from '../../../lib/solver'
import { parseMaxPodsParam } from '../../../lib/farming/storm-pod'
import { Params } from '../../../interfaces/api'
import { auth } from '../../../lib/auth'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '../../../types/cloudflare-env'

export const dynamic = 'force-dynamic'

const QUEST_SELECTION_LIMIT = 100

// Denormalized by name (not short ID — IDs were unstable across generations).
// Stores whichever side (selected/excluded) is smaller so the JSON stays compact.
const buildQuestSelection = (
  quests: { id: string; area: string; name: string }[],
  allowedQuests: string[]
): string => {
  const allowed = new Set(allowedQuests)
  const selectedQuests = quests.filter((q) => allowed.has(q.id))
  const excludedQuests = quests.filter((q) => !allowed.has(q.id))
  const mode = selectedQuests.length <= excludedQuests.length ? 'selected' : 'excluded'
  const side = mode === 'selected' ? selectedQuests : excludedQuests
  return JSON.stringify({
    total: quests.length,
    selected: selectedQuests.length,
    mode,
    quests: side.slice(0, QUEST_SELECTION_LIMIT).map(({ area, name }) => ({ area, name })),
    ...(side.length > QUEST_SELECTION_LIMIT ? { truncated: true } : {}),
  })
}

export type ParseItemCountsResult =
  | { ok: true; itemCounts: Record<string, number> }
  | { ok: false; error: string }

const parseItemCountPair = (
  pair: string
): { ok: true; entry: [string, number] } | { ok: false; error: string } => {
  const colonIdx = pair.indexOf(':')
  if (colonIdx === -1) {
    return { ok: false, error: 'Invalid items parameter format' }
  }
  const id = pair.slice(0, colonIdx)
  const countStr = pair.slice(colonIdx + 1).trim()
  if (!id || countStr === '') {
    return { ok: false, error: 'Invalid items parameter format' }
  }
  const count = Number(countStr)
  if (!Number.isFinite(count) || !Number.isInteger(count) || count < 0 || count > MAX_ITEM_COUNT) {
    return {
      ok: false,
      error: `Item count must be an integer between 0 and ${MAX_ITEM_COUNT}`,
    }
  }
  return { ok: true, entry: [id, count] }
}

/** `items=` クエリ文字列を検証・パースして { [id]: count } マップを返す。 */
export const parseItemCounts = (raw: string): ParseItemCountsResult => {
  const entries: [string, number][] = []
  for (const pair of raw.split(',').filter(Boolean)) {
    const parsed = parseItemCountPair(pair)
    if (!parsed.ok) return parsed
    entries.push(parsed.entry)
  }
  return { ok: true, itemCounts: Object.fromEntries(entries) }
}

export type VisibilityResult =
  | { ok: true; isPublic: number }
  | { ok: false; error: string }

/** 計算結果の公開設定（1=公開, 0=非公開）を決定する。未ログイン時の非公開要求は fail-closed でエラー。 */
export const resolveSolveVisibility = (
  userId: string,
  isPublicParam: string | null
): VisibilityResult => {
  const wantsPrivate = isPublicParam === 'false' || isPublicParam === '0'
  if (wantsPrivate) {
    if (userId === 'anonymous') {
      return { ok: false, error: 'Unauthorized: Private results require authentication' }
    }
    return { ok: true, isPublic: 0 }
  }
  return { ok: true, isPublic: 1 }
}

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams
  const itemsRaw = searchParams.get('items') || ''
  const questsRaw = searchParams.get('quests') || ''
  const apCoefficients = searchParams.get('ap_coefficients') || ''
  const isPublicParam = searchParams.get('isPublic')
  // 印は付けないほうが安全な側なので、文字列 `true` のときだけ真とする。
  const stockIncluded = searchParams.get('stockIncluded') === 'true'
  const maxPods = parseMaxPodsParam(searchParams.get('maxPods'))

  const parsedItems = parseItemCounts(itemsRaw)
  if (!parsedItems.ok) {
    return Response.json({ error: parsedItems.error }, { status: 400 })
  }
  const itemCounts = parsedItems.itemCounts

  const allowedQuests = questsRaw.split(',').filter(Boolean)

  const [{ env }, drops, session] = await Promise.all([
    getCloudflareContext({ async: true }) as unknown as Promise<{ env: CloudflareEnv }>,
    getDrops(),
    auth(),
  ])
  const db = env?.DB || (process.env as unknown as CloudflareEnv).DB

  // Apply AP coefficients (e.g., 0:0.5 for half AP on training grounds)
  if (apCoefficients) {
    const coeffs = Object.fromEntries(
      apCoefficients.split(',').map((pair) => {
        const [id, coeff] = pair.split(':')
        return [id, parseFloat(coeff) || 1]
      })
    )
    drops.quests = drops.quests.map((q) => {
      const coeffId = Object.keys(coeffs).find((id) => q.id.startsWith(id))
      if (coeffId) {
        return { ...q, ap: q.ap * coeffs[coeffId] }
      }
      return q
    })
  }

  const questSelectionJson = buildQuestSelection(drops.quests, allowedQuests)
  const userId = session?.user?.id || 'anonymous'
  const visibility = resolveSolveVisibility(userId, isPublicParam)
  if (!visibility.ok) {
    return Response.json({ error: visibility.error }, { status: 401 })
  }
  const isPublic = visibility.isPublic

  const params: Params = {
    objective: 'both',
    items: itemCounts,
    quests: allowedQuests,
    ...(stockIncluded ? { stockIncluded: true } : {}),
    ...(maxPods !== undefined ? { maxPods } : {}),
  }
  // Saved farming results must use nominal (campaign-free) AP so downstream KPIs
  // (calculation history, progress comparisons) stay stable across campaign periods.
  const result = solveBoth(drops, params, { applyCampaigns: false })
  const id = crypto.randomUUID()

  if (db) {
    try {
      await db.prepare(
        'INSERT INTO farming_results (id, user_id, objective, target_items, total_ap, total_lap, result_data, quest_selection, is_public) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(
          id,
          userId,
          'both',
          JSON.stringify(itemCounts),
          result.ap.total_ap,
          result.lap.total_lap,
          JSON.stringify(result),
          questSelectionJson,
          isPublic,
        )
        .run()
    } catch (e) {
      console.error('Failed to save to D1:', e)
    }
  }

  return Response.json({ ...result, id, isPublic: isPublic === 1 })
}
