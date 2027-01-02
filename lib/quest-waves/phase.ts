/**
 * 更新ジョブの敵のデータの段。直近1年のイベントの周回クエストと、ストームポッドを使うクエストの敵を KV に置く。
 * 通信と KV は引数で受け取る。
 */
import { origin, region } from '../../constants/atlasacademy'
import type { Quest } from '../master-data/types'
import {
  QUEST_WAVES_KEY,
  QUEST_WAVES_VERSION,
  type QuestWavesData,
  type WaveEnemy,
  type WaveQuest,
} from './types'

const FRESH_MS = 20 * 60 * 60 * 1000
const EVENT_WINDOW_SEC = 365 * 24 * 60 * 60
const CONCURRENCY = 8
/** 90++・90★★ のように記号が2つ以上のものと 100 以上を入れる。90+ は火力が要らないので入れない */
const HIGH_LEVEL = /^(?:90.{2,}|1\d\d)/
/** 対象のどれだけを超えて取れなければ、前の値を残すか（1件だけなら止めない） */
const MAX_FAILED_RATIO = 0.1

type SourceEvent = { name: string; startedAt: number; warIds: number[] }
type SourceMapQuest = {
  id: number
  name: string
  afterClear: string
  consume: number
  recommendLv: string
  openedAt: number
  phasesWithEnemies: number[]
}
type SourceWar = { spots: { quests: SourceMapQuest[] }[] }
type SourceEnemy = {
  deck: string
  hp: number
  svt: { className: string; attribute: string }
  traits: { id: number }[]
}
type SourceQuest = { openedAt: number; phasesWithEnemies: number[]; stages: { enemies: SourceEnemy[] }[] }

type PodQuest = Pick<Quest, 'aaQuestId' | 'name' | 'area'>
/** 敵を取る前のクエスト。`phase` が無ければ、1 を取ってから決める（ストームポッドのクエスト） */
type Target = Omit<WaveQuest, 'waves'> & { phase?: number }

type Logger = Pick<Console, 'error' | 'log' | 'warn'>

const readPrevious = (raw: string | null): QuestWavesData | null => {
  try {
    const data = JSON.parse(raw ?? 'null') as QuestWavesData | null
    return data?.version === QUEST_WAVES_VERSION && Array.isArray(data.quests) ? data : null
  } catch {
    return null
  }
}

const fetchJson = async <T>(fetchSource: typeof fetch, url: string): Promise<T> => {
  const response = await fetchSource(url)
  if (!response.ok) throw new Error(`${url} fetch failed: ${response.status}`)
  return response.json<T>()
}

const mapPooled = async <T, R>(items: readonly T[], map: (item: T) => Promise<R>): Promise<R[]> => {
  const results = Array.from<R>({ length: items.length })
  const queue = items.entries()
  const worker = async () => {
    for (const [i, item] of queue) results.splice(i, 1, await map(item))
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  return results
}

const eventTargets = async (fetchSource: typeof fetch, eventUrl: string, nowSec: number): Promise<Target[]> => {
  const events = await fetchJson<SourceEvent[]>(fetchSource, eventUrl)
  const wars = new Map(
    events
      .filter(e => e.startedAt <= nowSec && e.startedAt >= nowSec - EVENT_WINDOW_SEC)
      .flatMap(e => e.warIds.map(warId => [warId, e.name] as const)),
  )
  const targets = await mapPooled([...wars], async ([warId, group]) => {
    const war = await fetchJson<SourceWar>(fetchSource, `${origin}/nice/${region}/war/${warId}`)
    return war.spots
      .flatMap(spot => spot.quests)
      .filter(q =>
        q.afterClear === 'repeatLast' && q.consume === 40 && HIGH_LEVEL.test(q.recommendLv) &&
        q.openedAt <= nowSec && q.phasesWithEnemies.length > 0)
      .map(q => ({ id: q.id, name: q.name, group, phase: Math.max(...q.phasesWithEnemies) }))
  })
  return targets.flat()
}

const enemyOf = ({ hp, svt, traits }: SourceEnemy): WaveEnemy => ({
  hp,
  className: svt.className,
  attribute: svt.attribute,
  traits: traits.map(t => t.id),
})

const wavesOf = (quest: SourceQuest): WaveEnemy[][] =>
  quest.stages
    .map(stage => stage.enemies.filter(e => e.deck === 'enemy').map(e => enemyOf(e)))
    .filter(wave => wave.length > 0)

const fetchWaves = async (
  fetchSource: typeof fetch,
  { id, phase }: Target,
  nowSec: number,
): Promise<WaveEnemy[][]> => {
  const fetchPhase = (n: number) => fetchJson<SourceQuest>(fetchSource, `${origin}/nice/${region}/quest/${id}/${n}`)
  const quest = await fetchPhase(phase ?? 1)
  if (quest.openedAt > nowSec) return []
  const waves = wavesOf(quest)
  const last = Math.max(1, ...quest.phasesWithEnemies)
  if (waves.length > 0 || phase !== undefined || last === 1) return waves
  return wavesOf(await fetchPhase(last))
}

export const runQuestWavesPhase = async ({
  get,
  put,
  fetchSource = fetch,
  eventUrl,
  podQuests,
  now = Date.now,
  logger = console,
}: {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string) => Promise<void>
  fetchSource?: typeof fetch
  eventUrl: string
  /** クエスト効率のクエストのうち、ストームポッドを使うもの */
  podQuests: readonly PodQuest[]
  now?: () => number
  logger?: Logger
}): Promise<{ failed: boolean }> => {
  try {
    const previous = readPrevious(await get(QUEST_WAVES_KEY))
    if (previous && now() - Date.parse(previous.updatedAt) < FRESH_MS) {
      logger.log('Quest waves: updated less than 20 hours ago')
      return { failed: false }
    }
    const pods = podQuests.flatMap(({ aaQuestId: id, name, area }): Target[] =>
      id === undefined ? [] : [{ id, name, group: area }])
    if (pods.length === 0) throw new Error('no storm pod quests')
    const nowSec = now() / 1000
    const events = await eventTargets(fetchSource, eventUrl, nowSec)
    const targets = [...new Map([...pods, ...events].map(t => [t.id, t])).values()]
    const known = new Map(previous?.quests.map(q => [q.id, q.waves]))
    const failures: number[] = []
    const built = await mapPooled(targets, async (target): Promise<WaveQuest> => {
      const { id, name, group } = target
      try {
        return { id, name, group, waves: known.get(id) ?? (await fetchWaves(fetchSource, target, nowSec)) }
      } catch (error) {
        logger.warn(`Quest waves: skipped quest ${id}:`, error)
        failures.push(id)
        return { id, name, group, waves: [] }
      }
    })
    if (failures.length > Math.max(1, targets.length * MAX_FAILED_RATIO)) {
      throw new Error(`${failures.length} of ${targets.length} quests could not be fetched`)
    }
    const quests = built.filter(q => q.waves.length > 0)
    if (quests.length === 0) throw new Error('no quest has enemies')
    const data: QuestWavesData = { version: QUEST_WAVES_VERSION, quests, updatedAt: new Date(now()).toISOString() }
    await put(QUEST_WAVES_KEY, JSON.stringify(data))
    logger.log(`Quest waves: ${quests.length} of ${targets.length} quests`)
    return { failed: false }
  } catch (error) {
    logger.error('Failed to update quest waves:', error)
    return { failed: true }
  }
}
