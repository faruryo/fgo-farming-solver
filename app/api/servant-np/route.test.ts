import { describe, expect, it, vi } from 'vitest'
import { servantNpResponse } from './route'

describe('servantNpResponse', () => {
  it('streams the KV value of servant_np', async () => {
    const body = '{"servants":{}}'
    const get = vi.fn().mockResolvedValue(new Response(body).body)

    const response = await servantNpResponse({ kv: { get }, isLocal: false })

    expect(response.status).toBe(200)
    expect(await response.text()).toBe(body)
    expect(get).toHaveBeenCalledWith('servant_np', { type: 'stream', cacheTtl: 300 })
  })

  it('returns no-store 503 when there is no data', async () => {
    const response = await servantNpResponse({
      kv: { get: vi.fn().mockResolvedValue(null) },
      isLocal: true,
      loadLocal: vi.fn().mockResolvedValue(null),
    })

    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})
