import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getLocalItems } from './get-local-items'

vi.mock('./get-items', () => ({
  getItems: vi.fn(),
}))

const { getItems } = await import('./get-items')
const mockGetItems = vi.mocked(getItems)

describe('getLocalItems', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns empty array immediately without calling getItems when items is empty', async () => {
    const result = await getLocalItems([], 'ja')
    expect(result).toEqual([])
    expect(mockGetItems).not.toHaveBeenCalled()
  })

  it('calls getItems and returns items without throwing when Atlas Academy is available', async () => {
    mockGetItems.mockResolvedValue([])

    const items = [{ id: '6001', category: 'bronze', name: 'Test Material' }]
    const result = await getLocalItems(items, 'ja')

    expect(mockGetItems).toHaveBeenCalledWith('ja')
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('6001')
  })

  it('falls back to master data names when Atlas Academy is unavailable (no 500)', async () => {
    mockGetItems.mockRejectedValue(new Error('Network error'))

    const items = [{ id: '6001', category: 'bronze', name: 'Fallback Name' }]
    await expect(getLocalItems(items, 'ja')).resolves.toEqual([
      {
        id: '6001',
        category: 'bronze',
        largeCategory: '',
        shortName: 'Fallback Name',
        name: 'Fallback Name',
        icon: undefined,
      },
    ])
  })

  it('falls back gracefully for all items when Atlas Academy fails', async () => {
    mockGetItems.mockRejectedValue(new Error('Timeout'))

    const items = [
      { id: '6001', category: 'bronze', name: 'Item A' },
      { id: '6002', category: 'silver', name: 'Item B' },
    ]
    const result = await getLocalItems(items, 'ja')

    expect(result).toHaveLength(2)
    expect(result[0].name).toBe('Item A')
    expect(result[1].name).toBe('Item B')
  })

  it('short-circuits without calling getItems when locale is ja and all items have complete metadata', async () => {
    const items = [
      {
        id: '6001',
        category: '銅素材',
        largeCategory: '強化素材',
        shortName: '証',
        name: '英雄の証',
        icon: 'https://static.atlasacademy.io/JP/Items/6503.png',
        atlasId: 6503,
      },
      {
        id: '6002',
        category: '銀素材',
        largeCategory: '強化素材',
        name: '鳳凰の羽根',
        icon: 'https://static.atlasacademy.io/JP/Items/6501.png',
        atlasId: 6501,
      },
    ]

    const result = await getLocalItems(items, 'ja')

    expect(mockGetItems).not.toHaveBeenCalled()
    expect(result).toEqual([
      {
        id: '6001',
        category: '銅素材',
        largeCategory: '強化素材',
        shortName: '証',
        name: '英雄の証',
        icon: 'https://static.atlasacademy.io/JP/Items/6503.png',
        atlasId: 6503,
      },
      {
        id: '6002',
        category: '銀素材',
        largeCategory: '強化素材',
        shortName: '鳳凰の羽根',
        name: '鳳凰の羽根',
        icon: 'https://static.atlasacademy.io/JP/Items/6501.png',
        atlasId: 6501,
      },
    ])
  })

  it('calls getItems when locale is en even if all items have complete metadata', async () => {
    mockGetItems.mockResolvedValue([
      {
        id: 6503,
        name: "Proof of Hero",
        type: 'skillLvUp',
        uses: 'skill',
        detail: '',
        icon: 'https://static.atlasacademy.io/NA/Items/6503.png',
        background: 'bronze',
        priority: 201,
        dropPriority: 1,
        largeCategory: 'Common Items',
        category: 'Bronze',
      },
    ])

    const items = [
      {
        id: '6001',
        category: '銅素材',
        largeCategory: '強化素材',
        shortName: '証',
        name: '英雄の証',
        icon: 'https://static.atlasacademy.io/JP/Items/6503.png',
        atlasId: 6503,
      },
    ]

    const result = await getLocalItems(items, 'en')

    expect(mockGetItems).toHaveBeenCalledTimes(1)
    expect(mockGetItems).toHaveBeenCalledWith('en')
    expect(result[0].name).toBe('Proof of Hero')
    expect(result[0].category).toBe('Bronze')
  })

  it.each([
    ['missing icon', { icon: undefined }],
    ['blank icon', { icon: '   ' }],
    ['missing largeCategory', { largeCategory: '' }],
    ['missing atlasId', { atlasId: undefined }],
    ['non-positive atlasId', { atlasId: 0 }],
    ['blank name', { name: '  ' }],
  ])('calls getItems when any item has %s', async (_label, override) => {
    mockGetItems.mockResolvedValue([])

    const items = [
      {
        id: '6001',
        category: '銅素材',
        largeCategory: '強化素材',
        name: '英雄の証',
        icon: 'https://static.atlasacademy.io/JP/Items/6503.png',
        atlasId: 6503,
      },
      {
        id: '6002',
        category: '銀素材',
        largeCategory: '強化素材',
        name: '鳳凰の羽根',
        icon: 'https://static.atlasacademy.io/JP/Items/6501.png',
        atlasId: 6501,
        ...override,
      },
    ]

    await getLocalItems(items, 'ja')

    expect(mockGetItems).toHaveBeenCalledTimes(1)
    expect(mockGetItems).toHaveBeenCalledWith('ja')
  })
})
