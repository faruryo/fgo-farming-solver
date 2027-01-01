/** 更新ジョブが `MASTER_DATA` に置いた JSON を返す API の共通部分 */
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { canAccessFs } from './data-source'

export type KvJsonSource = { kv?: Pick<KVNamespace, 'get'>; isLocal: boolean }

export const getKvJsonSource = async (): Promise<KvJsonSource> => {
  try {
    const { env } = (await getCloudflareContext({ async: true })) as unknown as {
      env: { MASTER_DATA?: KVNamespace }
    }
    return { kv: env.MASTER_DATA, isLocal: await canAccessFs() }
  } catch {
    return { isLocal: await canAccessFs() }
  }
}

export const kvJsonResponse = async ({
  kv,
  isLocal,
  key,
  loadLocal,
  unavailableMessage,
}: KvJsonSource & {
  key: string
  loadLocal: () => Promise<unknown>
  unavailableMessage: string
}): Promise<Response> => {
  const unavailable = () => new Response(unavailableMessage, {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  })
  if (kv) {
    try {
      const stream = await kv.get(key, { type: 'stream', cacheTtl: 300 })
      if (stream) {
        return new Response(stream, {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
        })
      }
    } catch {
      // A local Miniflare binding can exist before the data is seeded.
    }
  }
  if (!isLocal) return unavailable()
  try {
    const local = await loadLocal()
    return local ? Response.json(local, { headers: { 'Cache-Control': 'no-store' } }) : unavailable()
  } catch {
    return unavailable()
  }
}
