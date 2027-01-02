/**
 * 更新ジョブの宝具のデータの段。`nice_servant` を前回の ETag で条件付きに取り、変わっていれば作り直して KV に置く。
 * 通信と KV は引数で受け取る。
 */
import { servantRequestHeaders } from '../servant-face-icons/phase'
import { buildServantNpData, type AttributeRelation, type ClassAttackRate, type ClassRelation, type NpSourceServant } from './build'
import { SERVANT_NP_KEY, SERVANT_NP_VERSION, type ServantNp, type ServantNpData } from './types'

/** 前回の何割を下回ったら、壊れた応答とみなすか */
const MIN_COUNT_RATIO = 0.9

type Counts = { servants: number; attackers: number }
const countsOf = (servants: Record<string, Partial<ServantNp>> = {}): Counts => {
  const all = Object.values(servants)
  return { servants: all.length, attackers: all.filter(s => s.attacks?.length).length }
}

/** `etag` は、同じ作り方で作った値のときだけ持つ（作り方を変えたら無条件で取り直す） */
type Previous = Counts & { etag: string | null }

const readPrevious = (raw: string | null): Previous | null => {
  try {
    const data = JSON.parse(raw ?? 'null') as Partial<ServantNpData> | null
    const counts = countsOf(data?.servants)
    if (counts.servants === 0) return null
    const current = data?.version === SERVANT_NP_VERSION && Boolean(data.affinity)
    return { ...counts, etag: current ? (data?.etag ?? null) : null }
  } catch {
    return null
  }
}

const fetchJson = async <T>(fetchSource: typeof fetch, url: string): Promise<T> => {
  const response = await fetchSource(url)
  if (!response.ok) throw new Error(`${url} fetch failed: ${response.status}`)
  return response.json<T>()
}

export const runServantNpPhase = async ({
  get,
  put,
  fetchSource = fetch,
  servantUrl,
  relationUrl,
  attackRateUrl,
  attributeRelationUrl,
  now = Date.now,
  logger = console,
}: {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string) => Promise<void>
  fetchSource?: typeof fetch
  servantUrl: string
  relationUrl: string
  attackRateUrl: string
  attributeRelationUrl: string
  now?: () => number
  logger?: Pick<Console, 'error' | 'log' | 'warn'>
}): Promise<{ failed: boolean }> => {
  try {
    const previous = readPrevious(await get(SERVANT_NP_KEY))
    const response = await fetchSource(servantUrl, { headers: servantRequestHeaders(previous?.etag) })
    // shortcut: 相性とクラス補正の表だけが変わっても作り直さない。新しいクラスはサーヴァントと一緒に増える。表だけが直されたら SERVANT_NP_VERSION を上げる
    if (response.status === 304) {
      logger.log('Servant NP data: nice_servant unchanged')
      return { failed: false }
    }
    if (!response.ok) throw new Error(`nice_servant fetch failed: ${response.status}`)
    const { servants, affinity, attributeAffinity, unknownTraits } = buildServantNpData(
      await response.json<NpSourceServant[]>(),
      await fetchJson<ClassRelation>(fetchSource, relationUrl),
      await fetchJson<ClassAttackRate>(fetchSource, attackRateUrl),
      await fetchJson<AttributeRelation>(fetchSource, attributeRelationUrl),
    )
    const before = previous ?? countsOf()
    const after = countsOf(servants)
    const dropped = (key: keyof Counts) => Reflect.get(after, key) < Reflect.get(before, key) * MIN_COUNT_RATIO
    if (after.servants === 0 || dropped('servants') || dropped('attackers')) {
      throw new Error(`servant data dropped: ${before.servants} (${before.attackers} attackers) -> ${after.servants} (${after.attackers})`)
    }
    if (unknownTraits.length > 0) logger.warn(`Servant NP data: unnamed special traits dropped: ${unknownTraits.join(', ')}`)
    const data: ServantNpData = {
      version: SERVANT_NP_VERSION,
      servants,
      affinity,
      attributeAffinity,
      etag: response.headers.get('etag'),
      updatedAt: new Date(now()).toISOString(),
    }
    await put(SERVANT_NP_KEY, JSON.stringify(data))
    logger.log(`Servant NP data: ${after.servants} servants`)
    return { failed: false }
  } catch (error) {
    logger.error('Failed to update servant NP data:', error)
    return { failed: true }
  }
}
