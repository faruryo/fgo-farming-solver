import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { D1_DATABASE_ID, d1Query, d1QueryIn } from './d1-rest'

const ACCOUNT = 'acc-123'
const CUSTOM_DB_ID = 'custom-db-id'
const queryUrl = (databaseId: string) =>
  `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${databaseId}/query`

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', ACCOUNT)
  vi.stubEnv('CLOUDFLARE_API_TOKEN', 'test-token')
  fetchMock = vi.fn(async () =>
    new Response(
      JSON.stringify({
        success: true,
        result: [{ results: [{ id: '1' }], success: true, meta: { duration: 1 } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('d1-rest', () => {
  it('posts parameterized SQL to the production D1 database endpoint', async () => {
    const result = await d1Query<{ id: string }>(
      'SELECT id FROM push_subscriptions WHERE user_id = ?',
      ['user-1'],
    )

    expect(D1_DATABASE_ID).toBe('4bb0a615-9079-4233-b57f-a5725b9eb4da')
    expect(result).toEqual([
      { results: [{ id: '1' }], success: true, meta: { duration: 1 } },
    ])
    expect(fetchMock).toHaveBeenCalledWith(queryUrl(D1_DATABASE_ID), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sql: 'SELECT id FROM push_subscriptions WHERE user_id = ?',
        params: ['user-1'],
      }),
    })
  })

  it('omits params when not provided and targets custom databaseId with d1QueryIn', async () => {
    await d1QueryIn(CUSTOM_DB_ID, 'SELECT 1')

    expect(fetchMock).toHaveBeenCalledWith(queryUrl(CUSTOM_DB_ID), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql: 'SELECT 1' }),
    })
  })

  it('throws when CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN is missing', async () => {
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '')
    await expect(d1Query('SELECT 1')).rejects.toThrow('CLOUDFLARE_ACCOUNT_ID')

    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', ACCOUNT)
    vi.stubEnv('CLOUDFLARE_API_TOKEN', '')
    await expect(d1Query('SELECT 1')).rejects.toThrow('CLOUDFLARE_API_TOKEN')
  })

  it('throws on non-2xx HTTP responses', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
    await expect(d1Query('SELECT 1')).rejects.toThrow('D1 query failed: 401 Unauthorized')
  })

  it('throws when Cloudflare API envelope reports success=false', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errors: [{ code: 7500, message: 'syntax error' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await expect(d1Query('BAD SQL')).rejects.toThrow('D1 query API error')
  })

  it('throws when an individual statement reports success=false', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          result: [{ results: [], success: false, meta: { error: 'constraint' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await expect(d1Query('INSERT INTO x VALUES (1)')).rejects.toThrow('D1 statement failed')
  })
})
