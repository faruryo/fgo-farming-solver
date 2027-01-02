import { describe, expect, it, vi } from 'vitest'
import { runQuestWavesPhase } from './phase'
import { QUEST_WAVES_VERSION, type QuestWavesData } from './types'

const EVENT_URL = 'https://example.test/basic_event.json'
const NICE = 'https://api.atlasacademy.io/nice/JP'
const NOW = Date.UTC(2027, 0, 2)
const SEC = NOW / 1000
const DAY = 24 * 60 * 60

const enemy = (deck = 'enemy') => ({
  deck,
  hp: 100,
  svt: { className: 'saber', attribute: 'sky', traits: [{ id: 1 }] },
  traits: [{ id: 2002 }],
})
const WAVES = [[{ hp: 100, className: 'saber', attribute: 'sky', traits: [2002] }]]

const questBody = (stages = [{ enemies: [enemy(), enemy('shift')] }], phasesWithEnemies = [1], openedAt = 0) =>
  ({ openedAt, phasesWithEnemies, stages })

const mapQuest = (id: number, over: object = {}) => ({
  id,
  name: `q${id}`,
  afterClear: 'repeatLast',
  consume: 40,
  recommendLv: '90++',
  openedAt: SEC - DAY,
  phasesWithEnemies: [1, 3],
  ...over,
})

const war = (...quests: object[]) => ({ spots: [{ quests }] })
const event = (warId: number, startedAt = SEC - DAY) => ({ name: `event${warId}`, startedAt, warIds: [warId] })

const POD = { aaQuestId: 9, name: '研鑽', area: '冠位研鑽戦：Saber' }

const bodies = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  [EVENT_URL]: [event(1)],
  [`${NICE}/war/1`]: war(mapQuest(11), mapQuest(12)),
  [`${NICE}/quest/9/1`]: questBody(),
  [`${NICE}/quest/11/3`]: questBody(),
  [`${NICE}/quest/12/3`]: questBody(),
  ...over,
})

const stored = (ids: number[], { hoursAgo = 20, version = QUEST_WAVES_VERSION } = {}) =>
  JSON.stringify({
    version,
    quests: ids.map(id => ({ id, name: 'old', group: 'old', waves: WAVES })),
    updatedAt: new Date(NOW - hoursAgo * 60 * 60 * 1000).toISOString(),
  })

const run = async ({
  previous = null as string | null,
  responses = bodies(),
  podQuests = [POD, POD],
} = {}) => {
  const table = new Map(Object.entries(responses))
  const fetchSource = vi.fn<typeof fetch>(input => {
    const body = table.get(input as string)
    return Promise.resolve(body === undefined ? new Response('down', { status: 502 }) : Response.json(body))
  })
  const put = vi.fn().mockResolvedValue(undefined)
  const result = await runQuestWavesPhase({
    get: vi.fn().mockResolvedValue(previous),
    put,
    fetchSource,
    eventUrl: EVENT_URL,
    podQuests,
    now: () => NOW,
    logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
  })
  const data = put.mock.calls[0] ? (JSON.parse(put.mock.calls[0][1] as string) as QuestWavesData) : null
  const urls = fetchSource.mock.calls.map(c => c[0] as string)
  return { result, put, data, urls, ids: data?.quests.map(q => q.id) }
}

describe('runQuestWavesPhase', () => {
  it('stores the enemies of the event quests and the storm pod quests once each', async () => {
    const { result, put, data, ids } = await run()

    expect(result).toEqual({ failed: false })
    expect(put.mock.calls[0][0]).toBe('quest_waves')
    expect(ids).toEqual([9, 11, 12])
    expect(data).toMatchObject({ version: QUEST_WAVES_VERSION, updatedAt: '2027-01-02T00:00:00.000Z' })
    expect(data?.quests[0]).toEqual({ id: 9, name: '研鑽', group: '冠位研鑽戦：Saber', waves: WAVES })
    expect(data?.quests[1].group).toBe('event1')
  })

  it('neither fetches nor writes within 20 hours', async () => {
    const { result, put, urls } = await run({ previous: stored([11], { hoursAgo: 19 }) })

    expect(result).toEqual({ failed: false })
    expect(urls).toEqual([])
    expect(put).not.toHaveBeenCalled()
  })

  it('fetches only the new quests, and drops the ones no longer targeted', async () => {
    const { data, urls, ids } = await run({ previous: stored([9, 11, 99]) })

    expect(ids).toEqual([9, 11, 12])
    expect(urls).toEqual([EVENT_URL, `${NICE}/war/1`, `${NICE}/quest/12/3`])
    expect(data?.quests[1]).toMatchObject({ name: 'q11', group: 'event1' })
  })

  it('fetches every quest again for another version, regardless of the time', async () => {
    const { urls } = await run({ previous: stored([9, 11, 12], { hoursAgo: 1, version: QUEST_WAVES_VERSION - 1 }) })

    expect(urls).toContain(`${NICE}/quest/11/3`)
  })

  it('skips events that have not started or started more than 365 days ago', async () => {
    const { urls } = await run({
      responses: bodies({ [EVENT_URL]: [event(1), event(2, SEC + 1), event(3, SEC - 366 * DAY)] }),
    })

    expect(urls.filter(u => u.includes('/war/'))).toEqual([`${NICE}/war/1`])
  })

  it.each([
    ['90', false], ['90+', false], ['90★', false], ['90++', true], ['90+++', true], ['90★★', true],
    ['100', true], ['100★★★', true], ['110★★★', true], ['120★★★', true], ['130★', true], ['85', false], ['9', false],
  ])('treats recommended Lv %s as a target: %s', async (recommendLv, included) => {
    const { ids } = await run({ responses: bodies({ [`${NICE}/war/1`]: war(mapQuest(11, { recommendLv })) }) })

    expect(ids).toEqual(included ? [9, 11] : [9])
  })

  it.each([
    ['cannot be repeated', { afterClear: 'close' }],
    ['costs less than 40 AP', { consume: 20 }],
    ['is not open yet', { openedAt: SEC + 1 }],
    ['has no phase with enemies', { phasesWithEnemies: [] }],
  ])('does not fetch a quest that %s', async (_, over) => {
    const { ids, urls } = await run({ responses: bodies({ [`${NICE}/war/1`]: war(mapQuest(11, over)) }) })

    expect(ids).toEqual([9])
    expect(urls.filter(u => u.includes('/quest/11/'))).toEqual([])
  })

  it('leaves out a quest whose enemies are empty, so that it is fetched again', async () => {
    const { ids } = await run({
      responses: bodies({ [`${NICE}/quest/11/3`]: questBody([{ enemies: [] }]) }),
    })

    expect(ids).toEqual([9, 12])
  })

  it('reads the last phase of a storm pod quest whose first phase has no enemies', async () => {
    const { ids } = await run({
      responses: bodies({
        [`${NICE}/quest/9/1`]: questBody([], [2]),
        [`${NICE}/quest/9/2`]: questBody(),
      }),
    })

    expect(ids).toContain(9)
  })

  it('skips only the quest that cannot be fetched', async () => {
    const { result, ids } = await run({ responses: bodies({ [`${NICE}/quest/11/3`]: undefined }) })

    expect(result).toEqual({ failed: false })
    expect(ids).toEqual([9, 12])
  })

  it.each([
    ['the event list cannot be fetched', { responses: bodies({ [EVENT_URL]: undefined }) }],
    ['one event map cannot be fetched', {
      responses: bodies({ [EVENT_URL]: [event(1), event(2)] }),
    }],
    ['more than one quest, and more than a tenth of them, cannot be fetched', {
      responses: bodies({ [`${NICE}/quest/11/3`]: undefined, [`${NICE}/quest/12/3`]: undefined }),
    }],
    ['there is no storm pod quest', { podQuests: [] }],
    ['no quest has enemies', { responses: { [EVENT_URL]: [] } }],
  ])('keeps the previous value and reports failure when %s', async (_, setup) => {
    const { result, put } = await run({ previous: stored([11], { version: QUEST_WAVES_VERSION - 1 }), ...setup })

    expect(result).toEqual({ failed: true })
    expect(put).not.toHaveBeenCalled()
  })
})
