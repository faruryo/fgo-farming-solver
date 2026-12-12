import { mkdtemp, mkdir, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MAX_ASSET_SIZE_BYTES,
  cleanAndCheckOpenNextAssets,
  findOversizedAssets,
  formatOversizedAssetsError,
} from './remove-fetch-cache.mjs'

describe('findOversizedAssets', () => {
  it('returns empty array for empty input', () => {
    expect(findOversizedAssets([])).toEqual([])
  })

  it('allows files up to and including exactly 25MiB', () => {
    const files = [
      { path: '.open-next/assets/small.js', size: 1024 },
      { path: '.open-next/assets/exact-limit.wasm', size: MAX_ASSET_SIZE_BYTES },
    ]
    expect(findOversizedAssets(files)).toEqual([])
  })

  it('flags files exceeding 25MiB by even 1 byte, sorted largest first', () => {
    const files = [
      { path: '.open-next/assets/ok.js', size: MAX_ASSET_SIZE_BYTES },
      { path: '.open-next/assets/just-over.wasm', size: MAX_ASSET_SIZE_BYTES + 1 },
      { path: '.open-next/cache/huge.cache', size: MAX_ASSET_SIZE_BYTES + 1024 },
    ]
    expect(findOversizedAssets(files)).toEqual([
      { path: '.open-next/cache/huge.cache', size: MAX_ASSET_SIZE_BYTES + 1024 },
      { path: '.open-next/assets/just-over.wasm', size: MAX_ASSET_SIZE_BYTES + 1 },
    ])
  })
})

describe('formatOversizedAssetsError', () => {
  it('includes file path, MiB size, and byte limit', () => {
    const msg = formatOversizedAssetsError([
      { path: '.open-next/assets/too-big.bin', size: MAX_ASSET_SIZE_BYTES + 1 },
    ])
    expect(msg).toContain('.open-next/assets/too-big.bin')
    expect(msg).toContain('25.00 MiB')
    expect(msg).toContain(String(MAX_ASSET_SIZE_BYTES))
  })
})

describe('cleanAndCheckOpenNextAssets', () => {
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
    const dir = await mkdtemp(join(tmpdir(), 'open-next-asset-check-'))
    tempDirs.push(dir)
    return dir
  }

  it('removes .open-next/cache/__fetch before checking asset sizes', async () => {
    const root = await createTempRoot()
    const fetchDir = join(root, '.open-next', 'cache', '__fetch')
    const assetsDir = join(root, '.open-next', 'assets')
    await mkdir(fetchDir, { recursive: true })
    await mkdir(assetsDir, { recursive: true })

    // Oversized file inside __fetch should be removed before the size check runs.
    const fetchFile = join(fetchDir, 'atlas.json')
    await writeFile(fetchFile, '')
    await truncate(fetchFile, MAX_ASSET_SIZE_BYTES + 1024)

    await writeFile(join(assetsDir, 'app.js'), 'console.log("ok")')

    const result = await cleanAndCheckOpenNextAssets(root)
    expect(result).toEqual({ removedFetchCache: true, checkedCount: 1 })
  })

  it('fails when a nested file under .open-next/assets exceeds 25MiB', async () => {
    const root = await createTempRoot()
    const nestedDir = join(root, '.open-next', 'assets', '_next', 'static')
    await mkdir(nestedDir, { recursive: true })

    const bigFile = join(nestedDir, 'oversized.wasm')
    await writeFile(bigFile, '')
    await truncate(bigFile, MAX_ASSET_SIZE_BYTES + 1)

    await expect(cleanAndCheckOpenNextAssets(root)).rejects.toThrow(
      '.open-next/assets/_next/static/oversized.wasm',
    )
  })

  it('fails when a file under .open-next/cache (outside __fetch) exceeds 25MiB', async () => {
    const root = await createTempRoot()
    const cacheDir = join(root, '.open-next', 'cache')
    await mkdir(cacheDir, { recursive: true })

    const bigCache = join(cacheDir, 'material.cache')
    await writeFile(bigCache, '')
    await truncate(bigCache, MAX_ASSET_SIZE_BYTES + 1)

    await expect(cleanAndCheckOpenNextAssets(root)).rejects.toThrow(
      '.open-next/cache/material.cache',
    )
  })

  it('succeeds when .open-next directories do not exist', async () => {
    const root = await createTempRoot()
    const result = await cleanAndCheckOpenNextAssets(root)
    expect(result).toEqual({ removedFetchCache: false, checkedCount: 0 })
  })
})
