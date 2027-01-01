import { readLocalJson } from '../../../lib/data-source'
import { getKvJsonSource, kvJsonResponse, type KvJsonSource } from '../../../lib/kv-json-response'
import { SERVANT_NP_KEY, SERVANT_NP_LOCAL_PATH, type ServantNpData } from '../../../lib/servant-np/types'

export const dynamic = 'force-dynamic'

// dev server には KV の値が無いので、更新ジョブを DRY_RUN=1 で走らせて書き出したファイルを読む
const loadLocalServantNp = () => readLocalJson<ServantNpData>(SERVANT_NP_LOCAL_PATH)

export const servantNpResponse = ({
  loadLocal = loadLocalServantNp,
  ...source
}: KvJsonSource & {
  loadLocal?: () => Promise<ServantNpData | null>
}): Promise<Response> =>
  kvJsonResponse({ ...source, key: SERVANT_NP_KEY, loadLocal, unavailableMessage: 'Servant NP data unavailable' })

export async function GET() {
  return servantNpResponse(await getKvJsonSource())
}
