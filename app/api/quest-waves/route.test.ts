import { describe, expect, it, vi } from 'vitest'
import { questWavesResponse } from './route'

describe('questWavesResponse', () => {
  it('streams the KV value of quest_waves', async () => {
    const body = '{"quests":[]}'
    const get = vi.fn().mockResolvedValue(new Response(body).body)

    const response = await questWavesResponse({ kv: { get }, isLocal: false })

    expect(response.status).toBe(200)
    expect(await response.text()).toBe(body)
    expect(get).toHaveBeenCalledWith('quest_waves', { type: 'stream', cacheTtl: 300 })
  })

  it('returns no-store 503 when there is no data', async () => {
    const response = await questWavesResponse({
      kv: { get: vi.fn().mockResolvedValue(null) },
      isLocal: true,
      loadLocal: vi.fn().mockResolvedValue(null),
    })

    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})
