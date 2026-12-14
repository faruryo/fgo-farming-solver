import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NiceServant } from '../interfaces/atlas-academy'
import { getNiceServant, isPlayableServant } from './get-nice-servants'
import { getNiceServantUrl } from './get-url'

const makeServant = (overrides: Partial<NiceServant> = {}): NiceServant => ({
  id: 100100,
  collectionNo: 2,
  name: 'アルトリア・ペンドラゴン',
  type: 'normal',
  flag: 'normal',
  className: 'saber',
  attribute: 'earth',
  rarity: 5,
  extraAssets: {
    faces: { ascension: {} },
    charaGraph: { ascension: {} },
  },
  ascensionMaterials: {},
  skillMaterials: {},
  appendSkillMaterials: {},
  ...overrides,
})

const mockResponse = (status: number, body: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(body),
  }) as unknown as Response

describe('getNiceServantUrl', () => {
  it('builds the default ja per-servant URL without query string', () => {
    expect(getNiceServantUrl('100100')).toBe(
      'https://api.atlasacademy.io/nice/JP/servant/100100'
    )
    expect(getNiceServantUrl(100100, 'ja')).toBe(
      'https://api.atlasacademy.io/nice/JP/servant/100100'
    )
  })

  it('appends ?lang=en for en locale', () => {
    expect(getNiceServantUrl('100100', 'en')).toBe(
      'https://api.atlasacademy.io/nice/JP/servant/100100?lang=en'
    )
  })
})

describe('isPlayableServant', () => {
  it.each([
    { type: 'normal', collectionNo: 1, expected: true },
    { type: 'heroine', collectionNo: 1, expected: true },
    { type: 'enemy', collectionNo: 1, expected: false },
    { type: 'enemyCollection', collectionNo: 1, expected: false },
    { type: 'enemyCollectionDetail', collectionNo: 1, expected: false },
    { type: 'normal', collectionNo: 0, expected: false },
    { type: 'heroine', collectionNo: 0, expected: false },
    { type: 'normal', collectionNo: -1, expected: false },
  ])(
    'returns $expected for type=$type and collectionNo=$collectionNo',
    ({ type, collectionNo, expected }) => {
      expect(isPlayableServant({ type, collectionNo })).toBe(expected)
    }
  )
})

describe('getNiceServant', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fetches a playable servant from the ja per-servant endpoint and never requests nice_servant.json', async () => {
    const servant = makeServant()
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, servant))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getNiceServant('100100')

    expect(result).toEqual(servant)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.atlasacademy.io/nice/JP/servant/100100'
    )
    for (const [calledUrl] of fetchMock.mock.calls) {
      expect(String(calledUrl)).not.toContain('nice_servant.json')
    }
  })

  it('fetches with ?lang=en when locale is en', async () => {
    const servant = makeServant({ name: 'Altria Pendragon' })
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, servant))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getNiceServant('100100', 'en')

    expect(result).toEqual(servant)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.atlasacademy.io/nice/JP/servant/100100?lang=en'
    )
  })

  it('accepts heroine servants with collectionNo > 0', async () => {
    const mash = makeServant({ id: 800100, collectionNo: 1, type: 'heroine' })
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, mash))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getNiceServant('800100', 'ja')

    expect(result).toEqual(mash)
  })

  it.each([
    '',
    '0',
    '-1',
    '0100100',
    'abc',
    '100100.5',
    ' 100100',
    '100100 ',
    '100100/extra',
    '../export/JP/nice_servant',
    '100100?lang=en',
    '100100#frag',
  ])('returns null without calling fetch for non-canonical id %j', async (invalidId) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const result = await getNiceServant(invalidId, 'ja')

    expect(result).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns null when Atlas Academy responds with 404', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(404, { detail: 'Not found' }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getNiceServant('99999999', 'ja')

    expect(result).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('throws on non-404 error HTTP statuses such as 500', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(500, { detail: 'Server error' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getNiceServant('100100', 'ja')).rejects.toThrow(/500/)
  })

  it('returns null for enemy-only or NPC servants returned by the API', async () => {
    const enemyServant = makeServant({ id: 9935500, collectionNo: 0, type: 'enemy' })
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(200, enemyServant))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getNiceServant('9935500', 'ja')

    expect(result).toBeNull()
  })
})
