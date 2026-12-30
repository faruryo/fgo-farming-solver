import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeSha256, syncOcrAssets, verifySha256 } from './sync-ocr-assets.mjs'

describe('sync-ocr-assets', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        await rm(dir, { recursive: true, force: true })
      }
    }
  })

  async function createTempRoot(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'sync-ocr-assets-'))
    tempDirs.push(dir)
    return dir
  }

  it('computes and verifies SHA-256 digests case-insensitively', () => {
    const payload = Buffer.from('paddle-ocr-model-bytes')
    const digest = computeSha256(payload)
    expect(verifySha256(payload, digest)).toBe(true)
    expect(verifySha256(payload, digest.toUpperCase())).toBe(true)
    expect(verifySha256(payload, '0'.repeat(64))).toBe(false)
  })

  it('copies ORT runtime files, downloads checksum-verified models, and skips up-to-date files on rerun', async () => {
    const root = await createTempRoot()
    const ortDist = join(root, 'node_modules', 'onnxruntime-web', 'dist')
    await mkdir(ortDist, { recursive: true })
    await writeFile(join(ortDist, 'ort-wasm-simd-threaded.wasm'), Buffer.from('wasm-binary'))
    await writeFile(join(ortDist, 'ort-wasm-simd-threaded.mjs'), Buffer.from('export default {}'))

    const detBytes = Buffer.from('det-model-bytes')
    const dictBytes = Buffer.from('a\nb\nc\n')
    const modelAssets = [
      {
        filename: 'PP-OCRv6_small_det.ort',
        url: 'https://example.test/det.ort',
        sha256: computeSha256(detBytes),
      },
      {
        filename: 'ppocrv6_dict.txt',
        url: 'https://example.test/dict.txt',
        sha256: computeSha256(dictBytes),
      },
    ]

    const toUrlString = (input: RequestInfo | URL): string => {
      if (typeof input === 'string') return input
      if (input instanceof URL) return input.href
      return input.url
    }

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = toUrlString(input)
      if (url === 'https://example.test/det.ort') {
        return new Response(detBytes, { status: 200 })
      }
      if (url === 'https://example.test/dict.txt') {
        return new Response(dictBytes, { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    const firstRun = await syncOcrAssets({
      rootDir: root,
      fetchImpl: fetchMock,
      maxAttempts: 1,
      modelAssets,
    })

    expect(firstRun).toEqual({
      ortCopied: 2,
      ortUpToDate: 0,
      modelsDownloaded: 2,
      modelsUpToDate: 0,
    })
    expect(await readFile(join(root, 'public/ocr/ort/ort-wasm-simd-threaded.wasm'))).toEqual(
      Buffer.from('wasm-binary'),
    )
    expect(await readFile(join(root, 'public/ocr/models/PP-OCRv6_small_det.ort'))).toEqual(detBytes)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const secondRun = await syncOcrAssets({
      rootDir: root,
      fetchImpl: fetchMock,
      maxAttempts: 1,
      modelAssets,
    })

    expect(secondRun).toEqual({
      ortCopied: 0,
      ortUpToDate: 2,
      modelsDownloaded: 0,
      modelsUpToDate: 2,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('rejects and does not write the target file when a downloaded model fails SHA-256 verification', async () => {
    const root = await createTempRoot()
    const ortDist = join(root, 'node_modules', 'onnxruntime-web', 'dist')
    await mkdir(ortDist, { recursive: true })
    await writeFile(join(ortDist, 'ort-wasm-simd-threaded.wasm'), Buffer.from('wasm'))
    await writeFile(join(ortDist, 'ort-wasm-simd-threaded.mjs'), Buffer.from('mjs'))

    const modelAssets = [
      {
        filename: 'PP-OCRv6_small_det.ort',
        url: 'https://example.test/corrupt.ort',
        sha256: computeSha256(Buffer.from('expected-bytes')),
      },
    ]

    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response(Buffer.from('tampered-bytes'), { status: 200 }),
    )

    await expect(
      syncOcrAssets({
        rootDir: root,
        fetchImpl: fetchMock,
        maxAttempts: 1,
        modelAssets,
      }),
    ).rejects.toThrow('SHA-256 mismatch for PP-OCRv6_small_det.ort')

    expect(existsSync(join(root, 'public/ocr/models/PP-OCRv6_small_det.ort'))).toBe(false)
  })

  it('re-downloads a corrupted existing model file on disk', async () => {
    const root = await createTempRoot()
    const ortDist = join(root, 'node_modules', 'onnxruntime-web', 'dist')
    const modelsDir = join(root, 'public', 'ocr', 'models')
    await mkdir(ortDist, { recursive: true })
    await mkdir(modelsDir, { recursive: true })
    await writeFile(join(ortDist, 'ort-wasm-simd-threaded.wasm'), Buffer.from('wasm'))
    await writeFile(join(ortDist, 'ort-wasm-simd-threaded.mjs'), Buffer.from('mjs'))
    await writeFile(join(modelsDir, 'PP-OCRv6_small_det.ort'), Buffer.from('stale-corrupt-file'))

    const goodBytes = Buffer.from('fresh-verified-model')
    const modelAssets = [
      {
        filename: 'PP-OCRv6_small_det.ort',
        url: 'https://example.test/det.ort',
        sha256: computeSha256(goodBytes),
      },
    ]

    const fetchMock = vi.fn<typeof fetch>(async () => new Response(goodBytes, { status: 200 }))

    const result = await syncOcrAssets({
      rootDir: root,
      fetchImpl: fetchMock,
      maxAttempts: 1,
      modelAssets,
    })

    expect(result.modelsDownloaded).toBe(1)
    expect(await readFile(join(modelsDir, 'PP-OCRv6_small_det.ort'))).toEqual(goodBytes)
  })
})
