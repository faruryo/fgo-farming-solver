import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Servant } from '../interfaces/atlas-academy'
import {
  MATERIAL_CATALOG_KEY,
  MATERIAL_CATALOG_SCHEMA_VERSION,
  MATERIAL_CLASS_NAMES,
  type MaterialCatalogV1,
} from './material-catalog'
import { getServants } from './get-servants'

vi.mock('./data-source', () => ({
  kvGetJson: vi.fn(),
}))

vi.mock('./cache', () => ({
  fetchJsonWithCache: vi.fn(),
}))

const { kvGetJson } = await import('./data-source')
const { fetchJsonWithCache } = await import('./cache')

const mockKvGetJson = vi.mocked(kvGetJson)
const mockFetchJsonWithCache = vi.mocked(fetchJsonWithCache)

const makeCatalog = (
  servants: MaterialCatalogV1['servants']
): MaterialCatalogV1 => ({
  schemaVersion: MATERIAL_CATALOG_SCHEMA_VERSION,
  updatedAt: 1700000000000,
  sources: {
    niceServant: {},
    niceItem: {},
  },
  servants,
  materials: {},
  items: [],
})

const makeAtlasServant = (
  overrides: Partial<Servant> &
    Pick<Servant, 'id' | 'name' | 'className' | 'rarity'>
): Servant => ({
  collectionNo: 1,
  type: 'normal',
  flag: 'normal',
  attribute: 'earth',
  extraAssets: { faces: {}, charaGraph: {} },
  ...overrides,
})

describe('getServants', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reads material_catalog_v1 from KV for locale ja with 0 external fetches and matches Atlas sort order', async () => {
    const catalog = makeCatalog([
      {
        id: 200100,
        collectionNo: 11,
        name: 'エミヤ',
        className: 'archer',
        rarity: 4,
        face: 'https://static.atlasacademy.io/JP/Faces/f_2001000.png',
      },
      {
        id: 100200,
        collectionNo: 3,
        name: 'アルトリア〔オルタ〕',
        className: 'saber',
        rarity: 4,
        face: null,
      },
      {
        id: 100100,
        collectionNo: 2,
        name: 'アルトリア・ペンドラゴン',
        className: 'saber',
        rarity: 5,
        face: 'https://static.atlasacademy.io/JP/Faces/f_1001000.png',
      },
      {
        id: 200200,
        collectionNo: 12,
        name: 'ギルガメッシュ',
        className: 'archer',
        rarity: 5,
        face: 'https://static.atlasacademy.io/JP/Faces/f_2002000.png',
      },
    ])
    mockKvGetJson.mockResolvedValue(catalog)

    const result = await getServants('ja')

    expect(mockKvGetJson).toHaveBeenCalledTimes(1)
    expect(mockKvGetJson).toHaveBeenCalledWith(MATERIAL_CATALOG_KEY)
    expect(mockFetchJsonWithCache).not.toHaveBeenCalled()
    expect(result.map((s) => s.id)).toEqual([100100, 100200, 200200, 200100])
    expect(result[0]).toMatchObject({
      id: 100100,
      collectionNo: 2,
      name: 'アルトリア・ペンドラゴン',
      className: 'saber',
      rarity: 5,
      type: 'normal',
      extraAssets: {
        faces: {
          ascension: {
            '1': 'https://static.atlasacademy.io/JP/Faces/f_1001000.png',
          },
        },
        charaGraph: {},
      },
    })
    expect(result[1].extraAssets.faces).toEqual({})
  })

  it('starts nice_enums.json and basic_servant.json in parallel when KV misses', async () => {
    mockKvGetJson.mockResolvedValue(null)

    let resolveEnums!: (value: { SvtClass: Record<string, string> }) => void
    let resolveServants!: (value: Servant[]) => void

    const enumsPromise = new Promise<{ SvtClass: Record<string, string> }>(
      (resolve) => {
        resolveEnums = resolve
      }
    )
    const servantsPromise = new Promise<Servant[]>((resolve) => {
      resolveServants = resolve
    })

    mockFetchJsonWithCache
      .mockReturnValueOnce(enumsPromise)
      .mockReturnValueOnce(servantsPromise)

    const pending = getServants('ja')

    // Flush the microtask queue so kvGetJson resolves and Promise.all starts both fetches
    await vi.waitFor(() => {
      expect(mockFetchJsonWithCache).toHaveBeenCalledTimes(2)
    })

    // Both fetches were started before either promise resolved
    expect(mockFetchJsonWithCache.mock.calls[0]?.[0]).toContain('nice_enums.json')
    expect(mockFetchJsonWithCache.mock.calls[1]?.[0]).toContain(
      'basic_servant.json'
    )

    const svtClassEnum = Object.fromEntries(
      MATERIAL_CLASS_NAMES.map((name, idx) => [String(idx + 1), name])
    )
    resolveEnums({ SvtClass: svtClassEnum })
    resolveServants([
      makeAtlasServant({
        id: 200100,
        name: 'エミヤ',
        className: 'archer',
        rarity: 4,
      }),
      makeAtlasServant({
        id: 999999,
        name: 'NPC Enemy',
        className: 'saber',
        rarity: 5,
        type: 'enemy',
      }),
      makeAtlasServant({
        id: 800100,
        name: 'マシュ',
        className: 'shielder',
        rarity: 4,
        type: 'heroine',
      }),
      makeAtlasServant({
        id: 100100,
        name: 'アルトリア',
        className: 'saber',
        rarity: 5,
      }),
      makeAtlasServant({
        id: 100200,
        name: 'アルトリア〔オルタ〕',
        className: 'saber',
        rarity: 4,
      }),
    ])

    const result = await pending
    expect(result.map((s) => s.id)).toEqual([100100, 100200, 200100, 800100])
  })

  it('skips KV and uses parallel Atlas Academy fetches for locale en', async () => {
    mockFetchJsonWithCache
      .mockResolvedValueOnce({
        SvtClass: { '1': 'saber', '2': 'archer' },
      })
      .mockResolvedValueOnce([
        makeAtlasServant({
          id: 200100,
          name: 'EMIYA',
          className: 'archer',
          rarity: 4,
        }),
        makeAtlasServant({
          id: 100100,
          name: 'Altria Pendragon',
          className: 'saber',
          rarity: 5,
        }),
      ])

    const result = await getServants('en')

    expect(mockKvGetJson).not.toHaveBeenCalled()
    expect(mockFetchJsonWithCache).toHaveBeenCalledTimes(2)
    expect(mockFetchJsonWithCache.mock.calls[1]?.[0]).toContain(
      'basic_servant_lang_en.json'
    )
    expect(result.map((s) => s.id)).toEqual([100100, 200100])
  })

  it('falls back to Atlas Academy when KV throws or returns empty servants', async () => {
    mockKvGetJson.mockRejectedValueOnce(new SyntaxError('Unexpected token'))
    mockFetchJsonWithCache
      .mockResolvedValueOnce({ SvtClass: { '1': 'saber' } })
      .mockResolvedValueOnce([
        makeAtlasServant({
          id: 100100,
          name: 'アルトリア',
          className: 'saber',
          rarity: 5,
        }),
      ])

    const fromError = await getServants('ja')
    expect(fromError.map((s) => s.id)).toEqual([100100])

    vi.clearAllMocks()
    mockKvGetJson.mockResolvedValueOnce(makeCatalog([]))
    mockFetchJsonWithCache
      .mockResolvedValueOnce({ SvtClass: { '1': 'saber' } })
      .mockResolvedValueOnce([
        makeAtlasServant({
          id: 100100,
          name: 'アルトリア',
          className: 'saber',
          rarity: 5,
        }),
      ])

    const fromEmpty = await getServants('ja')
    expect(fromEmpty.map((s) => s.id)).toEqual([100100])
    expect(mockFetchJsonWithCache).toHaveBeenCalledTimes(2)
  })
})
