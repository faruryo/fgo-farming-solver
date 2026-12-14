import { describe, expect, it } from 'vitest'
import { MAX_CLOUD_PAYLOAD_BYTES, parseJsonObject, readLimitedUtf8 } from './read-limited-utf8'

const streamFromChunks = (chunks: Uint8Array[]): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk)
      }
      controller.close()
    },
  })

describe('readLimitedUtf8', () => {
  it('returns empty string for null or empty stream', async () => {
    await expect(readLimitedUtf8(null, 16)).resolves.toBe('')
    await expect(readLimitedUtf8(streamFromChunks([]), 16)).resolves.toBe('')
  })

  it('decodes multi-chunk UTF-8 payloads up to the exact byte limit', async () => {
    const encoder = new TextEncoder()
    const payload = '{"name":"アルトリア"}'
    const bytes = encoder.encode(payload)
    const stream = streamFromChunks([bytes.subarray(0, 8), bytes.subarray(8)])

    await expect(readLimitedUtf8(stream, bytes.byteLength)).resolves.toBe(payload)
  })

  it('returns null and stops pulling when the byte limit is exceeded by 1 byte', async () => {
    const limit = 16
    const pulledChunks: number[] = []
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = new Uint8Array(8)
        pulledChunks.push(chunk.byteLength)
        controller.enqueue(chunk)
        if (pulledChunks.length >= 10) controller.close()
      },
    })

    await expect(readLimitedUtf8(stream, limit)).resolves.toBeNull()
    expect(pulledChunks).toEqual([8, 8, 8])
  })

  it('exports MAX_CLOUD_PAYLOAD_BYTES as 1 MiB', () => {
    expect(MAX_CLOUD_PAYLOAD_BYTES).toBe(1024 * 1024)
  })
})

describe('parseJsonObject', () => {
  it('parses valid plain JSON objects', () => {
    expect(parseJsonObject('{}')).toEqual({})
    expect(parseJsonObject('{"storage":{"material":"{}"}}')).toEqual({
      storage: { material: '{}' },
    })
  })

  it('rejects empty strings, malformed JSON, null, arrays, and primitives', () => {
    expect(parseJsonObject('')).toBeNull()
    expect(parseJsonObject('not-json')).toBeNull()
    expect(parseJsonObject('null')).toBeNull()
    expect(parseJsonObject('[1,2,3]')).toBeNull()
    expect(parseJsonObject('"text"')).toBeNull()
    expect(parseJsonObject('42')).toBeNull()
    expect(parseJsonObject('true')).toBeNull()
  })
})
