import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { MAX_CLOUD_PAYLOAD_BYTES } from '../../../../lib/http/read-limited-utf8'

const mockAuth = vi.fn()
vi.mock('../../../../lib/auth', () => ({
  auth: () => mockAuth(),
}))

const mockSaveSnapshot = vi.fn()
vi.mock('../../../../lib/progress/snapshot', () => ({
  saveSnapshot: (...args: unknown[]) => mockSaveSnapshot(...args),
}))

const mockDb = {}
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(async () => ({
    env: {
      DB: mockDb,
    },
  })),
}))

import { POST } from './route'

const postSnapshot = (body: BodyInit | null, headers?: HeadersInit) =>
  POST(
    new NextRequest('http://localhost/api/progress/snapshot', {
      method: 'POST',
      body,
      headers,
    }),
  )

describe('POST /api/progress/snapshot', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    mockSaveSnapshot.mockResolvedValue(undefined)
  })

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await postSnapshot(JSON.stringify({ storage: { material: '{}' } }))
    expect(res.status).toBe(401)
    expect(mockSaveSnapshot).not.toHaveBeenCalled()
  })

  it('returns 204 and persists snapshot when material is present and within the size limit', async () => {
    const payload = { storage: { material: '{"servants":[]}' } }
    const res = await postSnapshot(JSON.stringify(payload), { 'content-type': 'application/json' })

    expect(res.status).toBe(204)
    expect(mockSaveSnapshot).toHaveBeenCalledWith(mockDb, 'user-1', payload)
  })

  it('returns 204 without writing when material is absent', async () => {
    const res = await postSnapshot(JSON.stringify({ storage: { items: '{}' } }))

    expect(res.status).toBe(204)
    expect(mockSaveSnapshot).not.toHaveBeenCalled()
  })

  it('returns 413 without calling saveSnapshot when payload exceeds MAX_CLOUD_PAYLOAD_BYTES', async () => {
    const oversized = JSON.stringify({
      storage: { material: 'x'.repeat(MAX_CLOUD_PAYLOAD_BYTES + 1) },
    })
    const res = await postSnapshot(oversized, { 'content-type': 'application/json' })

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Payload too large' })
    expect(mockSaveSnapshot).not.toHaveBeenCalled()
  })

  it('returns 400 without calling saveSnapshot for empty, non-JSON, or non-object bodies', async () => {
    const invalidBodies: Array<BodyInit | null> = [
      null,
      '',
      'not-json',
      'null',
      '["array"]',
      '"primitive"',
      '42',
    ]

    for (const body of invalidBodies) {
      const res = await postSnapshot(body)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'Invalid body' })
    }

    expect(mockSaveSnapshot).not.toHaveBeenCalled()
  })
})
