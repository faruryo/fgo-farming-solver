import { auth } from '../../../lib/auth'
import {
  MAX_CLOUD_PAYLOAD_BYTES,
  parseJsonObject,
  readLimitedUtf8,
} from '../../../lib/http/read-limited-utf8'
import { saveSnapshot } from '../../../lib/progress/snapshot'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { NextRequest } from 'next/server'
import type { CloudflareEnv } from '../../../types/cloudflare-env'

export const dynamic = 'force-dynamic'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    console.log('[api/cloud GET] unauthorized')
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const key = `cloud:${session.user.id}`
  console.log('[api/cloud GET] userId:', session.user.id, 'key:', key)

  const { env } = (await getCloudflareContext({ async: true })) as unknown as {
    env: CloudflareEnv
  }
  const cloudSave = env?.CLOUD_SAVE || (process.env as unknown as CloudflareEnv).CLOUD_SAVE
  const data = await cloudSave.get(key)
  console.log('[api/cloud GET] data from KV:', data == null ? 'null' : `${data.length} chars`)

  if (data == null) {
    return Response.json({})
  }
  const parsed = parseJsonObject(data)
  if (parsed === null) {
    console.error('[api/cloud GET] corrupted KV data for key:', key)
    return Response.json({ error: 'Corrupted cloud data' }, { status: 500 })
  }
  console.log('[api/cloud GET] keys returned:', Object.keys(parsed))
  return Response.json(parsed)
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    console.log('[api/cloud POST] unauthorized')
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await readLimitedUtf8(req.body, MAX_CLOUD_PAYLOAD_BYTES)
  if (body === null) {
    return Response.json({ error: 'Payload too large' }, { status: 413 })
  }
  const parsed = parseJsonObject(body)
  if (parsed === null) {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const key = `cloud:${session.user.id}`
  console.log('[api/cloud POST] userId:', session.user.id, 'key:', key, 'body length:', body.length)

  const { env } = (await getCloudflareContext({ async: true })) as unknown as {
    env: CloudflareEnv
  }
  const cloudSave = env?.CLOUD_SAVE || (process.env as unknown as CloudflareEnv).CLOUD_SAVE
  const db = env?.DB || (process.env as unknown as CloudflareEnv).DB

  await Promise.all([
    cloudSave.put(key, body),
    db
      ? saveSnapshot(db, session.user.id, body).catch((e) =>
          console.error('[api/cloud POST] snapshot save failed:', e)
        )
      : Promise.resolve(),
  ])
  console.log('[api/cloud POST] put complete')

  return new Response(null, { status: 204 })
}
