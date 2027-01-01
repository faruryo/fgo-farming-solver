import { describe, it, expect, vi, beforeEach } from 'vitest'
import { normalizeItemName } from './item-naming'
import { compactNiceWarQuests, normalizeEtag } from './nice-war-source'
import {
  fetchActiveEvents,
  eventDropItems,
  extractApCampaigns,
  extractPodFreePeriods,
} from './atlas-events'
import { fetchDashboardMeta } from './dashboard'
import { fetchAndTransformData } from './update'

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn().mockRejectedValue(new Error('ENOENT: no such file or directory'))
}))

const fetchInputUrl = (input: string | URL | Request): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

describe('normalizeItemName', () => {
  it('maps standard abbreviations correctly', () => {
    expect(normalizeItemName('証')).toBe('英雄の証')
    expect(normalizeItemName('骨')).toBe('凶骨')
    expect(normalizeItemName('ﾗﾝﾀﾝ')).toBe('ゴーストランタン')
  })

  it('normalizes class items correctly', () => {
    // 輝石/魔石/秘石: AA名は兵種名そのまま（剣の輝石, 弓の魔石）
    expect(normalizeItemName('剣輝')).toBe('剣の輝石')
    expect(normalizeItemName('弓魔')).toBe('弓の魔石')
    expect(normalizeItemName('槍秘')).toBe('槍の秘石')
    // ピース/モニュメント: AA名はクラス名（セイバーピース）
    expect(normalizeItemName('騎ピ')).toBe('ライダーピース')
    expect(normalizeItemName('術モ')).toBe('キャスターモニュメント')
  })

  it('maps half-width kana abbreviations the same as full-width ones', () => {
    expect(normalizeItemName('ｶｹﾗ')).toBe('煌星のカケラ')
    expect(normalizeItemName('ｴｰﾃﾙ')).toBe('エーテル収光体')
    expect(normalizeItemName('ｴｰﾃﾙ')).toBe(normalizeItemName('エーテル'))
    expect(normalizeItemName('ｶｹﾗ')).toBe(normalizeItemName('カケラ'))
  })

  it('returns same name if no mapping found', () => {
    expect(normalizeItemName('未知の素材')).toBe('未知の素材')
  })
})

describe('fetchDashboardMeta', () => {
  const NOW = 1778773507 // 2026-05-15 (fixed for deterministic tests)
  const PERMANENT = 1893423600
  const ACTIVE_CLOSE = NOW + 86400       // closes tomorrow
  const EXPIRED_CLOSE = NOW - 86400      // closed yesterday
  const PERMANENT_CLOSE = PERMANENT + 1  // beyond sentinel

  const makeGacha = (id: number, type: string, closedAt = ACTIVE_CLOSE) => ({
    id,
    name: `ガチャ${id}`,
    type,
    imageId: id + 80000,
    openedAt: NOW - 3600,
    closedAt,
    featuredSvtIds: [100100],
  })

  const makeEvent = (id: number, banner: string, finishedAt = ACTIVE_CLOSE) => ({
    id,
    name: `イベント${id}`,
    type: 'eventQuest',
    banner,
    startedAt: NOW - 3600,
    endedAt: finishedAt,
    finishedAt,
    quests: [],
    svts: [],
  })

  const makeServant = (id: number) => ({
    id,
    name: `サーヴァント${id}`,
    rarity: 5,
    collectionNo: 400,
    type: 'normal',
  })

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    vi.setSystemTime(NOW * 1000)
  })

  it('includes only stone/chargeStone gachas, excludes friendPoint and permanent', async () => {
    const gachas = [
      makeGacha(1, 'stone'),
      makeGacha(2, 'chargeStone'),
      makeGacha(3, 'friendPoint'),       // excluded
      makeGacha(4, 'stone', EXPIRED_CLOSE),  // excluded (expired)
      makeGacha(5, 'stone', PERMANENT_CLOSE), // excluded (permanent)
    ]
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(gachas) } as Response)
      .mockResolvedValueOnce({ json: () => Promise.resolve([makeServant(100100)]) } as Response)

    // events は本番同様 opts 経由で渡す(prefetch されたアクティブイベント)。
    const result = await fetchDashboardMeta(undefined, {
      events: [makeEvent(1, 'https://example.com/banner.png')],
    })

    expect(result.gachas).toHaveLength(2)
    expect(result.gachas.map(g => g.id)).toEqual([1, 2])
  })

  it('adds the class to pickup servants and keeps servants missing from the list', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve([{ ...makeGacha(1, 'chargeStone'), featuredSvtIds: [100100, 999999] }]) } as Response)
      .mockResolvedValueOnce({ json: () => Promise.resolve([{ ...makeServant(100100), className: 'caster' }]) } as Response)

    const result = await fetchDashboardMeta(undefined, { events: [] })

    expect(result.gachas[0].pickupServants.map(s => [s.id, s.className])).toEqual([
      [100100, 'caster'],
      [999999, undefined],
    ])
  })

  it('generates correct SummonBanners URL for every gacha', async () => {
    const gachas = [makeGacha(10, 'stone'), makeGacha(20, 'chargeStone')]
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(gachas) } as Response)
      .mockResolvedValueOnce({ json: () => Promise.resolve([makeServant(100100)]) } as Response)

    const result = await fetchDashboardMeta(undefined, { events: [] })

    for (const g of result.gachas) {
      expect(g.banner).toMatch(/\/JP\/SummonBanners\/img_summon_\d+\.png$/)
    }
  })

  it('output is valid JSON with required DashboardMeta fields', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve([makeGacha(1, 'stone')]) } as Response)
      .mockResolvedValueOnce({ json: () => Promise.resolve([makeServant(100100)]) } as Response)

    const result = await fetchDashboardMeta(undefined, { events: [] })
    const serialized = JSON.stringify(result)

    expect(() => JSON.parse(serialized)).not.toThrow()
    expect(result).toHaveProperty('events')
    expect(result).toHaveProperty('gachas')
    expect(result).toHaveProperty('recentServants')
    expect(result).toHaveProperty('updatedAt')
    expect(Array.isArray(result.gachas)).toBe(true)
    result.gachas.forEach(g => {
      expect(g).toHaveProperty('id')
      expect(g).toHaveProperty('name')
      expect(g).toHaveProperty('banner')
      expect(g).toHaveProperty('openedAt')
      expect(g).toHaveProperty('closedAt')
      expect(g).toHaveProperty('pickupServants')
    })
  })
})

describe('fetchAndTransformData', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  it('generates short item IDs via toApiItemId and applies Top 5 filtering', async () => {
    const mockAAItems = [
      { id: 6001, name: '英雄の証', type: 'skillLvUp', background: 'bronze', priority: 200 },
      { id: 6002, name: '凶骨',     type: 'skillLvUp', background: 'bronze', priority: 201 },
    ]

    const mockCSV = `周回あたりのドロップ率（％）,,Best5表はこちら
エリア,クエスト名,,,銅素材,,,銅素材2
,,AP,データ数,証,骨
エリア1,クエストA,20,100,50,10
エリア1,クエストB,20,100,60,5
エリア1,クエストC,20,100,40,2
エリア2,クエストD,21,100,70,1
エリア2,クエストE,22,100,80,0
エリア2,クエストF,23,100,90,0
`

    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(mockAAItems) } as Response)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)
      .mockResolvedValueOnce({ text: () => Promise.resolve(mockCSV) } as Response)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)

    const data = await fetchAndTransformData()

    // Items have short IDs
    expect(data.items.find(i => i.name === '英雄の証')?.id).toBe('00')
    expect(data.items.find(i => i.name === '凶骨')?.id).toBe('01')

    // Quests have 3-char short IDs
    expect(data.quests.every(q => q.id.length === 3)).toBe(true)
    expect(data.quests.find(q => q.name === 'クエストA')?.id).toBe('100')
    expect(data.quests.find(q => q.name === 'クエストD')?.id).toBe('110')

    // Drop rates use single drop_rate field
    const proofRates = data.drop_rates.filter(dr => dr.item_id === '00')
    expect(proofRates.length).toBeGreaterThan(0)
    expect(proofRates.every(dr => 'drop_rate' in dr)).toBe(true)
    expect(proofRates.every(dr => !('drop_rate_1' in dr))).toBe(true)

    // Top 5 filtering: all 6 quests selected (union of both items' top5)
    expect(proofRates).toHaveLength(6)
    const sorted = [...proofRates].sort((a, b) => b.drop_rate - a.drop_rate)
    expect(sorted[0].drop_rate).toBe(0.9)
    expect(sorted[5].drop_rate).toBe(0.4)

    // campaigns field present (empty in this fixture since nice_event returned [])
    expect(data.campaigns).toEqual([])
  })

  it('pins quest/item IDs across generations when previous payload is provided (stable short IDs)', async () => {
    const mockAAItems = [
      { id: 6001, name: '英雄の証', type: 'skillLvUp', background: 'bronze', priority: 200 },
      { id: 6002, name: '凶骨',     type: 'skillLvUp', background: 'bronze', priority: 201 },
    ]

    const gen1CSV = `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材,,,銅素材2
,,AP,データ数,証,骨
エリア1,クエストA,20,100,50,10
エリア1,クエストB,20,100,60,5
エリア2,クエストD,21,100,70,1
`

    // 世代2: エリア0 が上流（ソート順で先頭）に挿入され、エリア1 内にも クエストA2 が挿入される
    const gen2CSV = `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材,,,銅素材2
,,AP,データ数,証,骨
エリア0,クエストZ,20,100,30,20
エリア1,クエストA,20,100,50,10
エリア1,クエストA2,20,100,55,8
エリア1,クエストB,20,100,60,5
エリア2,クエストD,21,100,70,1
`

    const mockRun = (csv: string) => {
      vi.mocked(fetch)
        .mockResolvedValueOnce({ json: () => Promise.resolve(mockAAItems) } as Response)
        .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)
        .mockResolvedValueOnce({ text: () => Promise.resolve(csv) } as Response)
        .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)
    }

    mockRun(gen1CSV)
    const gen1 = await fetchAndTransformData()

    // 世代1は位置ベース採番と一致し、id_registry が同梱される
    const idOf = (d: typeof gen1, name: string) => d.quests.find(q => q.name === name)?.id
    expect(idOf(gen1, 'クエストA')).toBe('100')
    expect(idOf(gen1, 'クエストB')).toBe('101')
    expect(idOf(gen1, 'クエストD')).toBe('110')
    expect(gen1.id_registry?.version).toBe(1)
    expect(Object.keys(gen1.id_registry?.quests ?? {})).toHaveLength(3)

    mockRun(gen2CSV)
    const gen2 = await fetchAndTransformData({ previous: gen1 })

    // 既存クエストのIDは上流挿入の影響を受けない（ピン留め）
    expect(idOf(gen2, 'クエストA')).toBe('100')
    expect(idOf(gen2, 'クエストB')).toBe('101')
    expect(idOf(gen2, 'クエストD')).toBe('110')
    // 新規はエリア内 max+1 / 新エリアは未使用プレフィックス
    expect(idOf(gen2, 'クエストA2')).toBe('102')
    expect(idOf(gen2, 'クエストZ')).toBe('120')

    // アイテムIDも atlasId ベースで維持される
    expect(gen2.items.find(i => i.name === '英雄の証')?.id).toBe('00')
    expect(gen2.items.find(i => i.name === '凶骨')?.id).toBe('01')

    // drop_rates の remap 整合: すべての quest_id が quests に存在する
    const questIds = new Set(gen2.quests.map(q => q.id))
    expect(gen2.drop_rates.every(dr => questIds.has(dr.quest_id))).toBe(true)

    // レジストリは追記されて同梱される（次世代へ引き継げる）
    expect(Object.keys(gen2.id_registry?.quests ?? {})).toHaveLength(5)
    expect(gen2.id_registry?.items['6001']).toBe('00')
    expect(gen2.id_registry?.areas['エリア0']).toBe('12')
  })

  it('pins published IDs when the previous payload has no id_registry (migration first run)', async () => {
    const mockAAItems = [
      { id: 6001, name: '英雄の証', type: 'skillLvUp', background: 'bronze', priority: 200 },
    ]
    const gen2CSV = `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材
,,AP,データ数,証
エリア0,クエストZ,20,100,30
エリア1,クエストA,20,100,50
`
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(mockAAItems) } as Response)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)
      .mockResolvedValueOnce({ text: () => Promise.resolve(gen2CSV) } as Response)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)

    // id_registry を持たない旧形式ペイロード（公開済みの quests/items のみ）
    const previous = {
      quests: [{ area: 'エリア1', name: 'クエストA', id: '100', section: 'Free', ap: 20 }],
      items: [{ id: '00', name: '英雄の証', category: '銅素材', atlasId: 6001 }],
    }
    const data = await fetchAndTransformData({ previous })

    expect(data.quests.find(q => q.name === 'クエストA')?.id).toBe('100')
    expect(data.quests.find(q => q.name === 'クエストZ')?.id).toBe('110')
    expect(data.items.find(i => i.name === '英雄の証')?.id).toBe('00')
    expect(data.id_registry?.areas['エリア1']).toBe('10')
  })

  it('resolves aaQuestId for 冠位研鑽戦 quests via 冠位戴冠戦 war alias', async () => {
    const mockAAItems = [
      { id: 6001, name: '英雄の証', type: 'skillLvUp', background: 'bronze', priority: 200 },
    ]

    // Atlas のクエスト名は spreadsheet クエスト名を内包し、warLongName は改行 + クラス名付き。
    // この組み合わせを正しく aaQuestId にマッピングできることを確認する。
    const mockWars = [
      {
        id: 8405,
        longName: '冠位戴冠戦\nアサシン',
        spots: [
          {
            quests: [
              { id: 94150501, name: '冠位研鑽戦〔アサシン〕 Ⅰ', spotName: '' },
              { id: 94150502, name: '冠位研鑽戦〔アサシン〕 Ⅱ', spotName: '' },
            ],
          },
        ],
      },
    ]

    const mockCSV = `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材
,,AP,データ数,証
冠位研鑽戦,〔アサシン〕 Ⅰ,40,100,50
冠位研鑽戦,〔アサシン〕 Ⅱ,40,100,40
`

    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(mockAAItems) } as Response)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(mockWars) } as Response)
      .mockResolvedValueOnce({ text: () => Promise.resolve(mockCSV) } as Response)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)

    const data = await fetchAndTransformData()

    const q1 = data.quests.find(q => q.name === '〔アサシン〕 Ⅰ')
    const q2 = data.quests.find(q => q.name === '〔アサシン〕 Ⅱ')
    expect(q1?.aaQuestId).toBe(94150501)
    expect(q2?.aaQuestId).toBe(94150502)
  })
})

const mockRun = (aaItems: unknown[], csv: string) => {
  vi.mocked(fetch)
    .mockResolvedValueOnce({ json: () => Promise.resolve(aaItems) } as Response)
    .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)
    .mockResolvedValueOnce({ text: () => Promise.resolve(csv) } as Response)
    .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) } as Response)
}

describe('fetchAndTransformData half-width kana headers', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  const proof = { id: 6503, name: '英雄の証', type: 'skillLvUp', background: 'bronze', priority: 200 }
  const lantern = { id: 6511, name: 'ゴーストランタン', type: 'skillLvUp', background: 'silver', priority: 260 }
  const lens = { id: 6551, name: '神彩のレンズ', type: 'skillLvUp', background: 'gold', priority: 290 }
  const ether = { id: 6556, name: 'エーテル収光体', type: 'skillLvUp', background: 'silver', priority: 253 }
  const shard = { id: 6544, name: '煌星のカケラ', type: 'skillLvUp', background: 'gold', priority: 285 }

  it('keeps the ｶｹﾗ column and its drop rates', async () => {
    mockRun([proof, shard], `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材,金素材
,,AP,データ数,証,ｶｹﾗ
エリア1,クエストA,20,100,50,3
`)
    const data = await fetchAndTransformData()

    const item = data.items.find(i => i.atlasId === 6544)
    expect(item).toMatchObject({ atlasId: 6544, shortName: 'ｶｹﾗ' })
    expect(data.drop_rates.find(dr => dr.item_id === item?.id)?.drop_rate).toBeCloseTo(0.03)
  })

  it('falls back to substring match on the full-width form of an unlisted half-width header', async () => {
    const crystal = { id: 6599, name: '星のクリスタル', type: 'skillLvUp', background: 'silver', priority: 290 }
    mockRun([proof, crystal], `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材,銀素材
,,AP,データ数,証,ｸﾘｽﾀﾙ
エリア1,クエストA,20,100,50,4
`)
    const data = await fetchAndTransformData()

    expect(data.items.find(i => i.atlasId === 6599)).toMatchObject({ shortName: 'ｸﾘｽﾀﾙ' })
  })

  it('keeps existing short item IDs and gives the newly matched items unique IDs', async () => {
    mockRun([proof, lantern, lens], `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材,銀素材,金素材
,,AP,データ数,証,ﾗﾝﾀﾝ,ﾚﾝｽﾞ
エリア1,クエストA,20,100,50,10,2
`)
    const previous = await fetchAndTransformData()

    mockRun([proof, lantern, lens, ether, shard], `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材,銀素材,金素材,銀素材,金素材
,,AP,データ数,証,ﾗﾝﾀﾝ,ﾚﾝｽﾞ,ｴｰﾃﾙ,ｶｹﾗ
エリア1,クエストA,20,100,50,10,2,5,3
`)
    const data = await fetchAndTransformData({ previous })

    const idOf = (d: typeof data, atlasId: number) => d.items.find(i => i.atlasId === atlasId)?.id
    for (const atlasId of [6503, 6511, 6551]) {
      expect(idOf(data, atlasId)).toBe(idOf(previous, atlasId))
    }
    const newIds = [idOf(data, 6556), idOf(data, 6544)]
    expect(newIds.every(id => typeof id === 'string' && id.length > 0)).toBe(true)
    const allIds = data.items.map(i => i.id)
    expect(new Set(allIds).size).toBe(allIds.length)
  })
})

describe('fetchAndTransformData farmable item audit', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  const annotations = (warn: { mock: { calls: unknown[][] } }) =>
    warn.mock.calls.map(c => String(c[0])).filter(s => s.startsWith('::warning'))

  const proof = { id: 6503, name: '英雄の証', type: 'skillLvUp', background: 'bronze', priority: 200 }
  const shard = { id: 6544, name: '煌星のカケラ', type: 'skillLvUp', background: 'gold', priority: 285 }
  const csv = `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材
,,AP,データ数,証
エリア1,クエストA,20,100,50
`

  it('warns with Atlas ID and name when a farmable item has no column', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mockRun([proof, shard], csv)
    const data = await fetchAndTransformData()

    expect(annotations(warn)).toEqual([
      '::warning title=farmable items missing from drops::6544 煌星のカケラ absent',
    ])
    expect(data.items).toHaveLength(1)
    warn.mockRestore()
  })

  it('escapes Atlas item names so they cannot start another workflow command', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const injected = { ...shard, name: '100%素材\r\n::error::偽' }
    mockRun([proof, injected], csv)
    await fetchAndTransformData()

    expect(annotations(warn)).toEqual([
      '::warning title=farmable items missing from drops::6544 100%25素材%0D%0A::error::偽 absent',
    ])
    warn.mockRestore()
  })

  it('does not warn when every farmable item has drop rates', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mockRun([proof], csv)
    const data = await fetchAndTransformData()

    expect(annotations(warn)).toEqual([])
    expect(data.items).toHaveLength(1)
    warn.mockRestore()
  })

  it('warns once that the audit was skipped when Atlas has an unknown background', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const odd = { id: 9999, name: '謎の素材', type: 'skillLvUp', background: 'platinum', priority: 250 }
    mockRun([proof, shard, odd], csv)
    const data = await fetchAndTransformData()

    const lines = annotations(warn)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^::warning::.*skipped/)
    expect(data.items).toHaveLength(1)
    warn.mockRestore()
  })
})

describe('extractApCampaigns', () => {
  const idMap = new Map<number, string>([
    [94145400, '20'],
    [94145410, '21'],
    [94146500, '22'],
    [4000701, '30'],
  ])

  it('extracts questAp campaigns and maps Atlas quest IDs to short IDs', () => {
    const events: any[] = [
      {
        id: 71683,
        name: '消費AP 50%DOWN',
        startedAt: 1000,
        endedAt: 2000,
        finishedAt: 2000,
        type: 'questCampaign',
        campaigns: [
          { target: 'questAp', calcType: 'multiplication', value: 500, idx: 1 },
        ],
        campaignQuests: [
          { questId: 94145400, phase: 0, isExcepted: false },
          { questId: 94145410, phase: 0, isExcepted: false },
          { questId: 94146500, phase: 0, isExcepted: false },
        ],
      },
    ]
    const result = extractApCampaigns(events, idMap)
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      id: 71683,
      calcType: 'multiplication',
      value: 500,
      validFrom: 1000,
      validTo: 2000,
    })
    expect(result[0].questIds.sort()).toEqual(['20', '21', '22'])
  })

  it('skips campaigns whose target is not questAp', () => {
    const events: any[] = [
      {
        id: 1,
        name: 'Drop UP',
        startedAt: 0,
        endedAt: 1,
        finishedAt: 1,
        type: 'questCampaign',
        campaigns: [{ target: 'questDrop', calcType: 'multiplication', value: 200 }],
        campaignQuests: [{ questId: 94145400, phase: 0, isExcepted: false }],
      },
    ]
    expect(extractApCampaigns(events, idMap)).toEqual([])
  })

  it('omits campaignQuests with isExcepted=true and unmappable Atlas IDs', () => {
    const events: any[] = [
      {
        id: 9,
        name: 'AP DOWN',
        startedAt: 100,
        endedAt: 200,
        finishedAt: 200,
        type: 'questCampaign',
        campaigns: [{ target: 'questAp', calcType: 'multiplication', value: 500 }],
        campaignQuests: [
          { questId: 94145400, phase: 0, isExcepted: false },     // mapped → '20'
          { questId: 94145410, phase: 0, isExcepted: true },      // excepted → drop
          { questId: 99999999, phase: 0, isExcepted: false },     // unmapped → drop
        ],
      },
    ]
    const result = extractApCampaigns(events, idMap)
    expect(result).toHaveLength(1)
    expect(result[0].questIds).toEqual(['20'])
  })

  it('returns no campaign when no mappable quests remain', () => {
    const events: any[] = [
      {
        id: 9,
        name: 'AP DOWN',
        startedAt: 0,
        endedAt: 1,
        finishedAt: 1,
        type: 'questCampaign',
        campaigns: [{ target: 'questAp', calcType: 'multiplication', value: 500 }],
        campaignQuests: [{ questId: 99999999, phase: 0, isExcepted: false }],
      },
    ]
    expect(extractApCampaigns(events, idMap)).toEqual([])
  })

  it('emits one Campaign entry per questAp campaign within the same event', () => {
    const events: any[] = [
      {
        id: 50,
        name: 'multi-campaign',
        startedAt: 0,
        endedAt: 10,
        finishedAt: 10,
        type: 'questCampaign',
        campaigns: [
          { target: 'questAp', calcType: 'multiplication', value: 500, idx: 1 },
          { target: 'questAp', calcType: 'fixedValue', value: 0, idx: 2 },
        ],
        campaignQuests: [{ questId: 4000701, phase: 0, isExcepted: false }],
      },
    ]
    const result = extractApCampaigns(events, idMap)
    expect(result).toHaveLength(2)
    expect(result.map(r => r.calcType).sort()).toEqual(['fixedValue', 'multiplication'])
    expect(result.every(r => r.questIds.length === 1 && r.questIds[0] === '30')).toBe(true)
  })

  it("omits campaignQuests whose afterClear is 'close' (first-clear-only)", () => {
    const events: any[] = [
      {
        id: 71679,
        name: '消費AP0！',
        startedAt: 0,
        endedAt: 10,
        finishedAt: 10,
        type: 'questCampaign',
        campaigns: [{ target: 'questAp', calcType: 'fixedValue', value: 0 }],
        campaignQuests: [
          { questId: 94145400, phase: 0, isExcepted: false }, // repeatLast → keep
          { questId: 94145410, phase: 0, isExcepted: false }, // close → drop
          { questId: 4000701, phase: 0, isExcepted: false }, // close → drop
        ],
      },
    ]
    const afterClearMap = new Map<number, string>([
      [94145400, 'repeatLast'],
      [94145410, 'close'],
      [4000701, 'close'],
    ])
    const result = extractApCampaigns(events, idMap, afterClearMap)
    expect(result).toHaveLength(1)
    expect(result[0].questIds).toEqual(['20'])
  })

  it("drops the whole campaign when every quest has afterClear='close'", () => {
    const events: any[] = [
      {
        id: 71679,
        name: '消費AP0！',
        startedAt: 0,
        endedAt: 10,
        finishedAt: 10,
        type: 'questCampaign',
        campaigns: [{ target: 'questAp', calcType: 'fixedValue', value: 0 }],
        campaignQuests: [
          { questId: 94145400, phase: 0, isExcepted: false },
          { questId: 4000701, phase: 0, isExcepted: false },
        ],
      },
    ]
    const afterClearMap = new Map<number, string>([
      [94145400, 'close'],
      [4000701, 'close'],
    ])
    expect(extractApCampaigns(events, idMap, afterClearMap)).toEqual([])
  })

  it('skips campaigns with unknown calcType but keeps known ones', () => {
    const events: any[] = [
      {
        id: 1,
        name: 'mixed',
        startedAt: 0,
        endedAt: 1,
        finishedAt: 1,
        type: 'questCampaign',
        campaigns: [
          { target: 'questAp', calcType: 'multiplication', value: 500 },
          { target: 'questAp', calcType: 'futureType', value: 100 },
        ],
        campaignQuests: [{ questId: 94145400, phase: 0, isExcepted: false }],
      },
    ]
    const result = extractApCampaigns(events, idMap)
    expect(result).toHaveLength(1)
    expect(result[0].calcType).toBe('multiplication')
  })
})

describe('extractPodFreePeriods', () => {
  const NOW = 1779000000 // arbitrary fixed timestamp
  const idMap = new Map<number, string>([
    [94150501, 'P0'],
    [94150502, 'P1'],
    [94150503, 'P2'],
  ])

  const baseEvent = {
    id: 71676,
    name: '期間限定 ストーム・ポッド消費なし！',
    type: 'questCampaign',
    startedAt: NOW - 86400,
    endedAt: NOW + 86400,
    finishedAt: NOW + 86400,
    campaigns: [{ target: 'questAp', calcType: 'multiplication', value: 1000, idx: 1 }],
    campaignQuests: [
      { questId: 94150501, phase: 0, isExcepted: false },
      { questId: 94150502, phase: 0, isExcepted: false },
      { questId: 94150503, phase: 0, isExcepted: false },
    ],
  } as any

  it('extracts pod-free periods by name (中黒あり)', () => {
    const result = extractPodFreePeriods([baseEvent], idMap, NOW)
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      id: 71676,
      name: '期間限定 ストーム・ポッド消費なし！',
      startedAt: NOW - 86400,
      endedAt: NOW + 86400,
    })
    expect(result[0].questIds.sort()).toEqual(['P0', 'P1', 'P2'])
  })

  it('also matches the legacy spelling without 中黒', () => {
    const ev = { ...baseEvent, name: 'ストームポッド消費なし' }
    const result = extractPodFreePeriods([ev], idMap, NOW)
    expect(result).toHaveLength(1)
  })

  it('ignores events whose name does not contain the marker', () => {
    const ev = { ...baseEvent, name: '消費AP 50%DOWN' }
    expect(extractPodFreePeriods([ev], idMap, NOW)).toEqual([])
  })

  it('ignores events whose type is not questCampaign', () => {
    const ev = { ...baseEvent, type: 'eventQuest' }
    expect(extractPodFreePeriods([ev], idMap, NOW)).toEqual([])
  })

  it('ignores events that are not currently active', () => {
    const futureEv = { ...baseEvent, startedAt: NOW + 100, endedAt: NOW + 1000, finishedAt: NOW + 1000 }
    const pastEv = { ...baseEvent, id: 71677, startedAt: NOW - 1000, endedAt: NOW - 100, finishedAt: NOW - 100 }
    expect(extractPodFreePeriods([futureEv, pastEv], idMap, NOW)).toEqual([])
  })

  it('drops unmappable Atlas quest IDs and excepted entries', () => {
    const ev = {
      ...baseEvent,
      campaignQuests: [
        { questId: 94150501, phase: 0, isExcepted: false },   // mapped → P0
        { questId: 94150502, phase: 0, isExcepted: true },    // excepted → drop
        { questId: 99999999, phase: 0, isExcepted: false },   // unmapped → drop
      ],
    }
    const result = extractPodFreePeriods([ev], idMap, NOW)
    expect(result).toHaveLength(1)
    expect(result[0].questIds).toEqual(['P0'])
  })

  it('returns empty when every quest is unmappable', () => {
    const ev = {
      ...baseEvent,
      campaignQuests: [{ questId: 99999999, phase: 0, isExcepted: false }],
    }
    expect(extractPodFreePeriods([ev], idMap, NOW)).toEqual([])
  })
})

describe('fetchActiveEvents', () => {
  const NOW = 1778773507 // 2026-05-15
  const PERMANENT = 1893423600

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  // Regression: the worker repeatedly hit exceededCpu because it parsed the full
  // ~40MB nice_event.json every run. This must NEVER be reintroduced — only the
  // lightweight basic_event.json + per-event detail endpoints may be fetched.
  it('fetches basic_event + per-event detail, never nice_event.json', async () => {
    const basic = [
      { id: 100, startedAt: NOW - 3600, finishedAt: NOW + 3600 }, // active
      { id: 200, startedAt: NOW - 7200, finishedAt: NOW - 3600 }, // expired
      { id: 300, startedAt: NOW + 3600, finishedAt: NOW + 7200 }, // not started
      { id: 400, startedAt: NOW - 3600, finishedAt: PERMANENT + 1 }, // permanent sentinel
    ]
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(basic) } as Response)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ id: 100, name: 'E100' }) } as Response)

    const events = await fetchActiveEvents(NOW)

    const urls = vi.mocked(fetch).mock.calls.map(c => fetchInputUrl(c[0]))
    expect(urls.some(u => u.includes('nice_event.json'))).toBe(false)
    expect(urls[0]).toContain('basic_event.json')
    // Only the single active, non-permanent, already-started event is detailed.
    expect(urls.filter(u => /\/event\/\d+$/.test(u))).toEqual([
      expect.stringContaining('/event/100'),
    ])
    expect(events).toEqual([{ id: 100, name: 'E100' }])
  })

  it('drops per-event fetches that fail without aborting the rest', async () => {
    const basic = [
      { id: 100, startedAt: NOW - 1, finishedAt: NOW + 1 },
      { id: 101, startedAt: NOW - 1, finishedAt: NOW + 1 },
    ]
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(basic) } as Response)
      .mockResolvedValueOnce({ ok: false, status: 500, json: () => Promise.resolve({}) } as Response)
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ id: 101, name: 'E101' }) } as Response)

    const events = await fetchActiveEvents(NOW)
    expect(events).toEqual([{ id: 101, name: 'E101' }])
  })
})

describe('eventDropItems', () => {
  it('derives distinct eventItem drops from shop cost items', () => {
    const ev: any = {
      shop: [
        { cost: { item: { id: 94155601, name: '褪せたマント', icon: 'a.png', type: 'eventItem' } } },
        { cost: { item: { id: 94155601, name: '褪せたマント', icon: 'a.png', type: 'eventItem' } } }, // dup
        { cost: { item: { id: 94155602, name: '古びた鉄兜', icon: 'b.png', type: 'eventItem' } } },
        { cost: { item: { id: 1, name: 'QP', icon: 'qp.png', type: 'qp' } } }, // non-eventItem, excluded
        { cost: undefined }, // no cost
      ],
    }
    expect(eventDropItems(ev)).toEqual([
      { id: 94155601, name: '褪せたマント', icon: 'a.png' },
      { id: 94155602, name: '古びた鉄兜', icon: 'b.png' },
    ])
  })

  it('returns empty array when the event has no shop', () => {
    expect(eventDropItems({ id: 1 } as any)).toEqual([])
  })
})

describe('fetchAndTransformData niceWarCache', () => {
  // Minimal 3-row CSV (header rows only, no quest data) to drive the transform
  // without exercising quest mapping — these tests focus on cache behavior.
  const mockCSV = `周回あたりのドロップ率（％）,,
エリア,クエスト名,,,銅素材
,,AP,データ数,証
`
  const mockItem = [{ id: 6001, name: '英雄の証', type: 'skillLvUp', background: 'bronze', priority: 200 }]

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  // Regression: nice_war (~23MB) parse is the phase-A exceededCpu hot spot. When the
  // KV cache has a compact mapping (refreshed out-of-band by the refresh-nice-war CI
  // job), the worker must use it as-is and must NOT fetch nice_war.json at all —
  // the conditional-GET path was removed because a killed 23MB-parse run leaves the
  // cache stale and makes the next run fail the same way (failure cascade).
  it('uses cached aaQuests without fetching nice_war.json at all', async () => {
    const cached = {
      etag: 'abc',
      aaQuests: [{ id: 94150501, name: 'Q1', spotName: '', afterClear: 'open', warLongName: 'W' }],
    }
    const cache = {
      get: vi.fn().mockResolvedValue(cached),
      put: vi.fn().mockResolvedValue(undefined),
    }
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(mockItem) } as Response) // nice_item
      .mockResolvedValueOnce({ text: () => Promise.resolve(mockCSV) } as Response) // CSV
      .mockResolvedValueOnce({ json: () => Promise.resolve([]) } as Response) // basic_event (events)

    await fetchAndTransformData({ niceWarCache: cache })

    expect(cache.get).toHaveBeenCalledOnce()
    expect(cache.put).not.toHaveBeenCalled() // CI ジョブが更新主体。worker は再キャッシュしない
    const urls = vi.mocked(fetch).mock.calls.map(c => fetchInputUrl(c[0]))
    expect(urls.some(u => u.includes('nice_war.json'))).toBe(false)
  })

  // 初回 cold(キャッシュ無し)のフォールバック: 全量取得して compact 化し、
  // compact mapping (id/name/spotName/afterClear/warLongName) を ETag 付きで KV へ温める。
  it('parses and caches the compact mapping on a cold cache', async () => {
    const cache = {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
    }
    const mockWars = [
      { id: 8405, longName: 'War', spots: [{ quests: [{ id: 94150501, name: 'Q1', spotName: 'S', afterClear: 'open' }] }] },
    ]
    const warHeaders: Record<string, string> = {
      etag: 'W/"newetag-gzip"',
      'last-modified': 'Fri, 05 Jun 2026 09:05:36 GMT',
    }
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(mockItem) } as Response) // nice_item
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        json: () => Promise.resolve(mockWars),
        headers: { get: (k: string) => warHeaders[k.toLowerCase()] ?? null },
      } as unknown as Response) // nice_war 200
      .mockResolvedValueOnce({ text: () => Promise.resolve(mockCSV) } as Response) // CSV
      .mockResolvedValueOnce({ json: () => Promise.resolve([]) } as Response) // basic_event

    await fetchAndTransformData({ niceWarCache: cache })

    // ETag は normalizeEtag で strong 化して保存(次回 304 を成立させるため)。
    // Last-Modified も保険の検証子として保存する。
    expect(cache.put).toHaveBeenCalledWith({
      etag: '"newetag-gzip"',
      lastModified: 'Fri, 05 Jun 2026 09:05:36 GMT',
      aaQuests: [{ id: 94150501, name: 'Q1', spotName: 'S', afterClear: 'open', warLongName: 'War' }],
    })
    // Conditional header omitted on a cold cache (no prior etag).
    const warCall = vi.mocked(fetch).mock.calls.find(c => fetchInputUrl(c[0]).includes('nice_war.json'))
    expect((warCall?.[1])?.headers).toBeUndefined()
  })

  // 空配列キャッシュ(壊れた値)は cold と同じ扱いで full fetch フォールバックに入ること。
  it('falls back to the full fetch when the cached aaQuests is empty', async () => {
    const cache = {
      get: vi.fn().mockResolvedValue({ etag: 'abc', aaQuests: [] }),
      put: vi.fn().mockResolvedValue(undefined),
    }
    vi.mocked(fetch)
      .mockResolvedValueOnce({ json: () => Promise.resolve(mockItem) } as Response) // nice_item
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        json: () => Promise.resolve([]),
        headers: { get: () => null },
      } as unknown as Response) // nice_war full fetch
      .mockResolvedValueOnce({ text: () => Promise.resolve(mockCSV) } as Response) // CSV
      .mockResolvedValueOnce({ json: () => Promise.resolve([]) } as Response) // basic_event

    await fetchAndTransformData({ niceWarCache: cache })

    const urls = vi.mocked(fetch).mock.calls.map(c => fetchInputUrl(c[0]))
    expect(urls.some(u => u.includes('nice_war.json'))).toBe(true)
  })
})

describe('compactNiceWarQuests', () => {
  // CI の refresh-nice-war ジョブと worker の cold フォールバックが共有する変換。
  // 後段で使う 5 項目だけを持つこと(全フィールドコピーは 23MB の object graph を
  // 二重化して GC 暴走 → exceededCpu を招くため禁止)。
  it('extracts only the 5 fields used downstream', () => {
    const wars = [
      {
        id: 8405,
        longName: 'War',
        extra: 'dropme',
        spots: [
          {
            quests: [
              { id: 94150501, name: 'Q1', spotName: 'S', afterClear: 'open', consume: 5, recommendLv: '90' },
            ],
          },
        ],
      },
      { id: 8406, longName: 'Empty war' }, // spots 無し
    ]
    expect(compactNiceWarQuests(wars)).toEqual([
      { id: 94150501, name: 'Q1', spotName: 'S', afterClear: 'open', warLongName: 'War' },
    ])
  })
})

describe('normalizeEtag', () => {
  it('strips a leading weak W/ prefix', () => {
    expect(normalizeEtag('W/"abc-gzip"')).toBe('"abc-gzip"')
  })
  it('leaves a strong etag untouched', () => {
    expect(normalizeEtag('"abc-gzip"')).toBe('"abc-gzip"')
  })
  it('handles an empty string', () => {
    expect(normalizeEtag('')).toBe('')
  })
})
