import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { MAX_CLOUD_PAYLOAD_BYTES } from '../../../lib/http/read-limited-utf8'

const mockAuth = vi.fn()
vi.mock('../../../lib/auth', () => ({
  auth: () => mockAuth(),
}))

const mockSaveSnapshot = vi.fn()
vi.mock('../../../lib/progress/snapshot', () => ({
  saveSnapshot: (...args: unknown[]) => mockSaveSnapshot(...args),
}))

const mockKvGet = vi.fn()
const mockKvPut = vi.fn()
const mockDb = {}

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: vi.fn(async () => ({
    env: {
      CLOUD_SAVE: {
        get: mockKvGet,
        put: mockKvPut,
      },
      DB: mockDb,
    },
  })),
}))

import { GET, POST } from './route'

const postCloud = (body: BodyInit | null, headers?: HeadersInit) =>
  POST(
    new NextRequest('http://localhost/api/cloud', {
      method: 'POST',
      body,
      headers,
    }),
  )

describe('GET /api/cloud', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET()
    expect(res.status).toBe(401)
    expect(mockKvGet).not.toHaveBeenCalled()
  })

  it('returns 200 with {} when no KV key exists', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    mockKvGet.mockResolvedValue(null)

    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({})
    expect(mockKvGet).toHaveBeenCalledWith('cloud:user-1')
  })

  it('returns 200 with parsed JSON object when KV data is valid', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    const stored = { storage: { material: '{}' }, metadata: { updatedAt: '2026-01-01T00:00:00Z' } }
    mockKvGet.mockResolvedValue(JSON.stringify(stored))

    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(stored)
  })

  it('returns 500 with structured JSON error when KV contains corrupted or non-object data', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })

    mockKvGet.mockResolvedValueOnce('not-valid-json')
    const malformedRes = await GET()
    expect(malformedRes.status).toBe(500)
    expect(await malformedRes.json()).toEqual({ error: 'Corrupted cloud data' })

    mockKvGet.mockResolvedValueOnce('["array"]')
    const arrayRes = await GET()
    expect(arrayRes.status).toBe(500)
    expect(await arrayRes.json()).toEqual({ error: 'Corrupted cloud data' })

    errorSpy.mockRestore()
  })
})

describe('POST /api/cloud', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } })
    mockKvPut.mockResolvedValue(undefined)
    mockSaveSnapshot.mockResolvedValue(undefined)
  })

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await postCloud(JSON.stringify({ storage: {} }))
    expect(res.status).toBe(401)
    expect(mockKvPut).not.toHaveBeenCalled()
    expect(mockSaveSnapshot).not.toHaveBeenCalled()
  })

  it('returns 204 and writes to KV and D1 for a valid JSON object within the size limit', async () => {
    const payload = JSON.stringify({ storage: { material: '{"1":10}' }, metadata: { deviceId: 'd1' } })
    const res = await postCloud(payload, { 'content-type': 'application/json' })

    expect(res.status).toBe(204)
    expect(mockKvPut).toHaveBeenCalledWith('cloud:user-1', payload)
    expect(mockSaveSnapshot).toHaveBeenCalledWith(mockDb, 'user-1', payload)
  })

  it('returns 413 without touching KV or D1 when the payload exceeds MAX_CLOUD_PAYLOAD_BYTES', async () => {
    const oversized = JSON.stringify({ pad: 'a'.repeat(MAX_CLOUD_PAYLOAD_BYTES + 1) })
    const res = await postCloud(oversized, { 'content-type': 'application/json' })

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Payload too large' })
    expect(mockKvPut).not.toHaveBeenCalled()
    expect(mockSaveSnapshot).not.toHaveBeenCalled()
  })

  it('returns 400 without touching KV or D1 for non-JSON, empty, null, array, or primitive bodies', async () => {
    const invalidBodies: Array<BodyInit | null> = [
      null,
      '',
      'not-json',
      'null',
      '[1,2,3]',
      '"string"',
      '123',
    ]

    for (const body of invalidBodies) {
      const res = await postCloud(body)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'Invalid JSON body' })
    }

    expect(mockKvPut).not.toHaveBeenCalled()
    expect(mockSaveSnapshot).not.toHaveBeenCalled()
  })
})
