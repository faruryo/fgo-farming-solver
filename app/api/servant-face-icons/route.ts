import { readLocalJson } from '../../../lib/data-source'
import { getKvJsonSource, kvJsonResponse, type KvJsonSource } from '../../../lib/kv-json-response'
import { SERVANT_FACE_ICONS_KEY, SERVANT_FACE_ICONS_LOCAL_PATH } from '../../../lib/servant-face-icons/face-icons'
import type { FaceIconData } from '../../../lib/servant-roster-import/types'

export const dynamic = 'force-dynamic'

// dev server には KV の値が無いので、更新ジョブを DRY_RUN=1 で走らせて書き出したファイルを読む
const loadLocalFaceIcons = () => readLocalJson<FaceIconData>(SERVANT_FACE_ICONS_LOCAL_PATH)

export const servantFaceIconsResponse = ({
  loadLocal = loadLocalFaceIcons,
  ...source
}: KvJsonSource & {
  loadLocal?: () => Promise<FaceIconData | null>
}): Promise<Response> =>
  kvJsonResponse({
    ...source,
    key: SERVANT_FACE_ICONS_KEY,
    loadLocal,
    unavailableMessage: 'Servant face icons unavailable',
  })

export async function GET() {
  return servantFaceIconsResponse(await getKvJsonSource())
}
