import { describe, expect, it, vi } from 'vitest'
import { runServantNpPhase } from './phase'
import { SERVANT_NP_VERSION } from './types'

const SERVANT_URL = 'https://example.test/nice_servant.json'
const RELATION_URL = 'https://example.test/NiceClassRelation.json'
const RATE_URL = 'https://example.test/NiceClassAttackRate.json'

const ATTRIBUTE_URL = 'https://example.test/NiceAttributeRelation.json'

const DAMAGE = { funcType: 'damageNp', funcTargetType: 'enemyAll', svals: [{ Value: 3000 }] }

const servants = (count: number, attackers = count) =>
  Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    collectionNo: i + 1,
    name: `s${i}`,
    type: 'normal',
    className: 'saber',
    rarity: 5,
    traits: [],
    atkGrowth: [],
    skills: [],
    classPassive: [],
    noblePhantasms: i < attackers ? [{ id: 1, card: '2', name: 'np', functions: [DAMAGE] }] : [],
  }))

const atlas = (bodies: Record<string, Response>) =>
  vi.fn<typeof fetch>(input =>
    Promise.resolve(new Map(Object.entries(bodies)).get(input as string) ?? new Response('not found', { status: 404 })),
  )

const ok = (count: number, attackers?: number) => ({
  [SERVANT_URL]: new Response(JSON.stringify(servants(count, attackers)), { headers: { etag: '"v2"' } }),
  [RELATION_URL]: Response.json({ saber: {} }),
  [RATE_URL]: Response.json({ saber: 1000 }),
  [ATTRIBUTE_URL]: Response.json({ human: { sky: 1100 } }),
})

const previous = (count: number, version = SERVANT_NP_VERSION) =>
  JSON.stringify({
    version,
    servants: Object.fromEntries(Array.from({ length: count }, (_, i) => [i, { attacks: [{}] }])),
    affinity: {},
    etag: 'W/"v1"',
  })

const run = async (stored: string | null, bodies: Record<string, Response>) => {
  const fetchSource = atlas(bodies)
  const put = vi.fn().mockResolvedValue(undefined)
  const result = await runServantNpPhase({
    get: vi.fn().mockResolvedValue(stored),
    put,
    fetchSource,
    servantUrl: SERVANT_URL,
    relationUrl: RELATION_URL,
    attackRateUrl: RATE_URL,
    attributeRelationUrl: ATTRIBUTE_URL,
    now: () => Date.UTC(2027, 0, 1),
    logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
  })
  const sentEtag = new Headers(fetchSource.mock.calls[0][1]?.headers).get('If-None-Match')
  return { result, put, fetchSource, sentEtag }
}

describe('runServantNpPhase', () => {
  it.each([['no previous value', null], ['a broken previous value', '{"servants":']])(
    'fetches unconditionally and writes with %s',
    async (_, stored) => {
      const { result, put, sentEtag } = await run(stored, ok(2))

      expect(result).toEqual({ failed: false })
      expect(sentEtag).toBeNull()
      expect(put.mock.calls[0][0]).toBe('servant_np')
      expect(JSON.parse(put.mock.calls[0][1] as string)).toMatchObject({ etag: '"v2"', updatedAt: '2027-01-01T00:00:00.000Z' })
    },
  )

  it('writes nothing when nice_servant is unchanged', async () => {
    const { result, put, fetchSource, sentEtag } = await run(previous(2), {
      [SERVANT_URL]: new Response(null, { status: 304 }),
    })

    expect(result).toEqual({ failed: false })
    expect(sentEtag).toBe('"v1"')
    expect(fetchSource).toHaveBeenCalledOnce()
    expect(put).not.toHaveBeenCalled()
  })

  it('rebuilds the value made by another version even when nice_servant is unchanged', async () => {
    const { result, put, sentEtag } = await run(previous(2, SERVANT_NP_VERSION - 1), ok(2))

    expect(result).toEqual({ failed: false })
    expect(sentEtag).toBeNull()
    expect(JSON.parse(put.mock.calls[0][1] as string)).toMatchObject({ version: SERVANT_NP_VERSION })
  })

  it('keeps the previous value of another version when too few servants are left', async () => {
    const { result, put } = await run(previous(10, SERVANT_NP_VERSION - 1), ok(8))

    expect(result).toEqual({ failed: true })
    expect(put).not.toHaveBeenCalled()
  })

  it.each([
    ['nice_servant cannot be fetched', { [SERVANT_URL]: new Response('down', { status: 502 }) }],
    ['the attribute relation cannot be fetched', { ...ok(10), [ATTRIBUTE_URL]: new Response('down', { status: 502 }) }],
    ['the class relation cannot be fetched', { ...ok(10), [RELATION_URL]: new Response('down', { status: 502 }) }],
    ['less than 90% of the servants are left', ok(8)],
    ['less than 90% of the attacking noble phantasms are left', ok(10, 8)],
  ])('keeps the previous value and reports failure when %s', async (_, bodies) => {
    const { result, put } = await run(previous(10), bodies)

    expect(result).toEqual({ failed: true })
    expect(put).not.toHaveBeenCalled()
  })

  it('writes when exactly 90% of the servants are left', async () => {
    const { result, put } = await run(previous(10), ok(9))

    expect(result).toEqual({ failed: false })
    expect(put).toHaveBeenCalledOnce()
  })
})
