/**
 * master-data 更新ジョブ(CI 版)。旧 fgo-data-updater worker の scheduled() と
 * 同じ処理を GitHub Actions 上で実行する(.github/workflows/update-master-data.yml)。
 *
 * 背景: Workers 無料プランの CPU enforcement は公称 10ms 超の invocation を
 * 確率的に kill する(超過頻度に応じて段階的に厳格化)。改善後でも定常 ~120ms
 * かかる本ジョブを worker で回す限り exceededCpu はゼロにならないため、
 * CPU 無制限の CI へ移管した。
 *
 * KV へは Cloudflare REST API でアクセスする(scripts/kv-rest.ts 参照)。
 *
 * ローカル検証: DRY_RUN=1 で KV 書き込みをスキップし、読み込みは
 * /tmp/adj2.json(all_drops_json)・/tmp/nwaa.json(nice_war_aaquests)が
 * あればそれを使う。servant_face_icons・servant_np・quest_waves は KV の代わりに
 * cache/ の下の JSON を読み書きする。
 */
import { fetchAndTransformData } from '../lib/master-data/update'
import { fetchDashboardMeta } from '../lib/master-data/dashboard'
import {
  fetchActiveEvents,
  fetchBasicServants,
  type BasicServantEntry,
} from '../lib/master-data/atlas-events'
import type { NiceWarCache } from '../lib/master-data/nice-war-source'
import type { MasterData } from '../lib/master-data/types'
import { validateDashboardMeta, validateMasterData } from '../lib/master-data/validation'
import { waveCountSeedFrom } from '../lib/master-data/wave-count'
import { kvGet, kvPut, dryRunLocalFiles } from './kv-rest'
import { getUrl } from '../lib/get-url'
import { runMaterialCatalogPhase } from '../lib/material-catalog-phase'
import { runServantFaceIconsPhase } from '../lib/servant-face-icons/phase'
import { SERVANT_FACE_ICONS_KEY, SERVANT_FACE_ICONS_LOCAL_PATH } from '../lib/servant-face-icons/face-icons'
import { runServantNpPhase } from '../lib/servant-np/phase'
import { SERVANT_NP_KEY, SERVANT_NP_LOCAL_PATH } from '../lib/servant-np/types'
import { runQuestWavesPhase } from '../lib/quest-waves/phase'
import { QUEST_WAVES_KEY, QUEST_WAVES_LOCAL_PATH } from '../lib/quest-waves/types'
import { questConsumesPod } from '../lib/quest-consumes-pod'
import { mkdir, writeFile } from 'node:fs/promises'

const MASTER_DATA_KEY = 'all_drops_json'
const DASHBOARD_META_KEY = 'dashboard_meta'
const SERVANTS_LIST_KEY = 'servants_list'
const NICE_WAR_CACHE_KEY = 'nice_war_aaquests'

const DRY_RUN = process.env.DRY_RUN === '1'
dryRunLocalFiles[MASTER_DATA_KEY] = '/tmp/adj2.json'
dryRunLocalFiles[NICE_WAR_CACHE_KEY] = '/tmp/nwaa.json'
// 顔のアイコン・宝具・敵のデータは、DRY_RUN では KV の代わりにローカルのファイル(repo の根から
// の相対パス)を読み書きする。KV の値が無い dev server の API がこれを読む
Object.assign(dryRunLocalFiles, {
  [SERVANT_FACE_ICONS_KEY]: SERVANT_FACE_ICONS_LOCAL_PATH,
  [SERVANT_NP_KEY]: SERVANT_NP_LOCAL_PATH,
  [QUEST_WAVES_KEY]: QUEST_WAVES_LOCAL_PATH,
})

const putFaceIcons = async (key: string, value: string) => {
  if (!DRY_RUN) return kvPut(key, value)
  // SERVANT_FACE_ICONS_LOCAL_PATH と同じパス(fs に渡すパスは文字列のリテラルにする)
  await mkdir('cache', { recursive: true })
  await writeFile('cache/servant-face-icons.json', value, 'utf8')
  console.log(`[dry-run] ${key} -> ${SERVANT_FACE_ICONS_LOCAL_PATH}`)
}

const putServantNp = async (key: string, value: string) => {
  if (!DRY_RUN) return kvPut(key, value)
  // SERVANT_NP_LOCAL_PATH と同じパス
  await mkdir('cache', { recursive: true })
  await writeFile('cache/servant-np.json', value, 'utf8')
  console.log(`[dry-run] ${key} -> ${SERVANT_NP_LOCAL_PATH}`)
}

const putQuestWaves = async (key: string, value: string) => {
  if (!DRY_RUN) return kvPut(key, value)
  // QUEST_WAVES_LOCAL_PATH と同じパス
  await mkdir('cache', { recursive: true })
  await writeFile('cache/quest-waves.json', value, 'utf8')
  console.log(`[dry-run] ${key} -> ${QUEST_WAVES_LOCAL_PATH}`)
}

const niceWarCache: NiceWarCache = {
  async get() {
    const raw = await kvGet(NICE_WAR_CACHE_KEY)
    if (!raw) return null
    try {
      return JSON.parse(raw)
    } catch (e) {
      console.warn('Failed to parse nice_war cache; ignoring:', e)
      return null
    }
  },
  // 鮮度の維持は refresh-nice-war.yml の担当。本ジョブは cold フォールバック時のみ温める。
  async put(value) {
    await kvPut(NICE_WAR_CACHE_KEY, JSON.stringify(value))
  },
}

async function readPreviousMasterData(): Promise<MasterData | null> {
  try {
    const prior = await kvGet(MASTER_DATA_KEY)
    if (!prior) return null
    const parsed = JSON.parse(prior) as MasterData
    console.log(
      `Loaded previous master data: ${parsed.quests?.length ?? 0} quests, registry ${
        Object.keys(parsed.id_registry?.quests ?? {}).length
      } quest entries / ${Object.keys(parsed.id_registry?.items ?? {}).length} item entries`
    )
    return parsed
  } catch (e) {
    console.warn('Failed to read previous master data from KV:', e)
    return null
  }
}

// quest_waves: 騎ごとに周回クエストで宝具が活きる件数を数えるための敵のデータ。
// 検査に落ちた一覧からストームポッドのクエストが欠けても消えないよう、前回の一覧と合わせる
const updateQuestWaves = (...sources: (MasterData | null)[]) =>
  runQuestWavesPhase({
    get: kvGet,
    put: putQuestWaves,
    eventUrl: getUrl('basic_event', 'ja'),
    podQuests: sources.flatMap(s => s?.quests ?? []).filter(q => questConsumesPod(q.area)),
  })

async function main() {
  console.log(`Running master data update (CI)${DRY_RUN ? ' [dry-run]' : ''}...`)
  // アクティブイベントは drops 変換(AP キャンペーン)とダッシュボードの両方で必要。
  // 二重取得しないよう、ここで1回だけ取得して共有する。
  let events: Awaited<ReturnType<typeof fetchActiveEvents>> | undefined
  try {
    events = await fetchActiveEvents()
  } catch (e) {
    console.warn('Failed to prefetch active events; phases will fetch individually:', e)
  }

  const previous = await readPreviousMasterData()
  let failed = false

  // material_catalog_v1: 巨大な Atlas JSON の parse は CI で済ませ、Worker には
  // 検証済みの軽量スナップショットだけを配信させる。
  const materialCatalog = await runMaterialCatalogPhase({
    get: kvGet,
    put: kvPut,
    servantUrl: getUrl('nice_servant', 'ja'),
    itemUrl: getUrl('nice_item', 'ja'),
    equipUrl: getUrl('nice_equip', 'ja'),
    eventUrl: getUrl('basic_event', 'ja'),
  })
  failed ||= materialCatalog.failed

  // servant_face_icons: スクリーンショットの顔の照合用に、顔のアイコンを 16×16 に縮めたデータ。
  // 育成の素材の一覧の段の条件付き取得は顔を1枚しか持たないので、nice_servant は自分で取る。
  const faceIcons = await runServantFaceIconsPhase({
    get: kvGet,
    put: putFaceIcons,
    servantUrl: getUrl('nice_servant', 'ja'),
  })
  failed ||= faceIcons.failed

  // servant_np: 宝具を重ねる価値の判定用。nice_servant の条件付き取得の目印を自分で持つ。
  const servantNp = await runServantNpPhase({
    get: kvGet,
    put: putServantNp,
    servantUrl: getUrl('nice_servant', 'ja'),
    relationUrl: getUrl('NiceClassRelation', 'ja'),
    attackRateUrl: getUrl('NiceClassAttackRate', 'ja'),
    attributeRelationUrl: getUrl('NiceAttributeRelation', 'ja'),
  })
  failed ||= servantNp.failed

  // drops (all_drops_json)
  let dropsData: MasterData | null = null
  try {
    console.log('Fetching and transforming master data (drops)...')
    // CI には Workers の subrequest 上限が無いが、Atlas への礼儀として waveCount の
    // 新規 fetch は 50 件/run に抑える(seed 併用で数 run のうちに全件埋まる)。
    dropsData = await fetchAndTransformData({
      events,
      waveCountSeed: waveCountSeedFrom(previous),
      waveCountMaxFetch: 50,
      niceWarCache,
      previous: previous ?? undefined,
    })
    const v = validateMasterData(dropsData)
    if (!v.ok) {
      console.warn(`Refusing to overwrite MASTER_DATA KV with degraded payload: ${v.reason}`)
    } else {
      await kvPut(MASTER_DATA_KEY, JSON.stringify(dropsData))
      console.log('Successfully updated MASTER_DATA KV')
    }
  } catch (e) {
    console.error('Failed to update drops KV data:', e)
    failed = true
  }

  const questWaves = await updateQuestWaves(previous, dropsData)
  failed ||= questWaves.failed

  // basic_servant は dashboard と servants_list で共有(二重 fetch 回避)
  let servants: BasicServantEntry[] | undefined
  try {
    servants = await fetchBasicServants()
  } catch (e) {
    console.warn('Failed to prefetch basic servants; phases will fetch individually:', e)
  }

  // dashboard_meta
  try {
    console.log('Fetching dashboard metadata...')
    const dashboardMeta = await fetchDashboardMeta(dropsData?.quests, { events, servants })
    const v = validateDashboardMeta(dashboardMeta)
    if (!v.ok) {
      console.warn(`Refusing to overwrite DASHBOARD_META KV with degraded payload: ${v.reason}`)
    } else {
      await kvPut(DASHBOARD_META_KEY, JSON.stringify(dashboardMeta))
      console.log('Successfully updated DASHBOARD_META KV')
    }
  } catch (e) {
    console.error('Failed to update dashboard meta KV data:', e)
    failed = true
  }

  // servants_list
  try {
    console.log('Updating servants list...')
    const allServants = servants ?? (await fetchBasicServants())
    const filtered = allServants
      .filter(s => (s.type === 'normal' || s.type === 'heroine') && s.collectionNo > 0)
      .map(s => ({ id: s.id, name: s.name, rarity: s.rarity }))
    await kvPut(SERVANTS_LIST_KEY, JSON.stringify(filtered))
    console.log('Successfully updated SERVANTS_LIST KV')
  } catch (e) {
    console.error('Failed to update servants list KV data:', e)
    failed = true
  }

  // どこかのフェーズで失敗していたら run を赤にして気付けるようにする
  // (worker 時代は黙って次の cron 任せだった)
  if (failed) process.exit(1)
}

main().catch(e => {
  console.error(e)
  process.exit(1)
})
