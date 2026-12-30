import { NextRequest } from 'next/server'
import { auth } from '../../../lib/auth'
import { getServantsList } from '../../../lib/get-nice-servants'
import { buildProgressResponse } from '../../../lib/progress/summary'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '../../../types/cloudflare-env'
import type { ChaldeaState } from '../../../hooks/create-chaldea-state'

export const dynamic = 'force-dynamic'

type ProgressRequestBody = {
  current?: {
    chaldea?: ChaldeaState | null
    itemCounts?: Record<string, string | number> | null
    checkedQuests?: string[] | null
    totalAp?: number | null
  }
}

async function tryDevMockResponse(): Promise<Response | null> {
  if (process.env.NODE_ENV !== 'development') return null
  // Dynamic import keeps dev-mock.ts out of the production bundle entirely.
  const { getDevMockResponse } = await import('./dev-mock')
  const mock = await getDevMockResponse()
  return mock ? Response.json(mock) : null
}

async function resolveD1Database(): Promise<CloudflareEnv['DB'] | undefined> {
  let env: CloudflareEnv | undefined
  try {
    const context = (await getCloudflareContext({ async: true })) as unknown as {
      env: CloudflareEnv
    }
    env = context?.env || (context as unknown as CloudflareEnv)
  } catch (err) {
    console.warn('[api/progress] Failed to get Cloudflare context locally:', err)
  }
  return env?.DB || (process.env as unknown as CloudflareEnv).DB
}

async function parseProgressBody(req: NextRequest): Promise<ProgressRequestBody> {
  try {
    return (await req.json()) as ProgressRequestBody
  } catch {
    return {}
  }
}

export async function POST(req: NextRequest) {
  const session = await auth()

  if (!session?.user?.id) {
    const mockRes = await tryDevMockResponse()
    if (mockRes) return mockRes
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = await resolveD1Database()
  if (!db) {
    const mockRes = await tryDevMockResponse()
    if (mockRes) return mockRes
    return Response.json({ error: 'D1 unavailable' }, { status: 503 })
  }

  const body = await parseProgressBody(req)
  const servants = await getServantsList().catch(() => [])
  const current = body.current

  const response = await buildProgressResponse({
    db,
    userId: session.user.id,
    current: {
      chaldea: current?.chaldea ?? null,
      itemCounts: current?.itemCounts ?? null,
      checkedQuests: current?.checkedQuests ?? null,
      totalAp: current?.totalAp ?? null,
    },
    servants: servants.map((s) => ({ id: s.id, name: s.name, rarity: s.rarity })),
  })

  return Response.json(response)
}
