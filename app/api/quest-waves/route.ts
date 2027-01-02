import { readLocalJson } from '../../../lib/data-source'
import { getKvJsonSource, kvJsonResponse, type KvJsonSource } from '../../../lib/kv-json-response'
import { QUEST_WAVES_KEY, QUEST_WAVES_LOCAL_PATH, type QuestWavesData } from '../../../lib/quest-waves/types'

export const dynamic = 'force-dynamic'

// dev server には KV の値が無いので、更新ジョブを DRY_RUN=1 で走らせて書き出したファイルを読む
const loadLocalQuestWaves = () => readLocalJson<QuestWavesData>(QUEST_WAVES_LOCAL_PATH)

export const questWavesResponse = ({
  loadLocal = loadLocalQuestWaves,
  ...source
}: KvJsonSource & {
  loadLocal?: () => Promise<QuestWavesData | null>
}): Promise<Response> =>
  kvJsonResponse({ ...source, key: QUEST_WAVES_KEY, loadLocal, unavailableMessage: 'Quest waves data unavailable' })

export async function GET() {
  return questWavesResponse(await getKvJsonSource())
}
