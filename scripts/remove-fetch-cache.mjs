/**
 * Remove the __fetch cache from .open-next/cache/ before deploy, and verify
 * that no file under .open-next/assets or .open-next/cache exceeds the
 * Cloudflare Workers 25MiB static asset limit.
 *
 * Removing __fetch prevents the large Atlas Academy JSON (82MB) from being
 * included in Cloudflare Workers static assets; the pre-rendered page cache
 * (*.cache) is sufficient for serving /material.
 */
import { existsSync } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MAX_ASSET_SIZE_BYTES = 25 * 1024 * 1024
export const ASSET_CHECK_DIRS = ['.open-next/assets', '.open-next/cache']

/**
 * @typedef {{ path: string, size: number }} AssetFileEntry
 */

/**
 * Pure filter returning files strictly larger than maxBytes, sorted largest first.
 * @param {readonly AssetFileEntry[]} files
 * @param {number} [maxBytes]
 * @returns {AssetFileEntry[]}
 */
export function findOversizedAssets(files, maxBytes = MAX_ASSET_SIZE_BYTES) {
  return files
    .filter((file) => file.size > maxBytes)
    .toSorted((a, b) => b.size - a.size || a.path.localeCompare(b.path))
}

/**
 * Format a clear error message listing files that exceed the Workers asset limit.
 * @param {readonly AssetFileEntry[]} oversized
 * @param {number} [maxBytes]
 * @returns {string}
 */
export function formatOversizedAssetsError(oversized, maxBytes = MAX_ASSET_SIZE_BYTES) {
  const limitMiB = (maxBytes / (1024 * 1024)).toFixed(2)
  const lines = oversized.map((file) => {
    const sizeMiB = (file.size / (1024 * 1024)).toFixed(2)
    return `  - ${file.path} (${sizeMiB} MiB / ${file.size} bytes)`
  })
  return `Cloudflare Workers static asset limit (${limitMiB} MiB / ${maxBytes} bytes) exceeded:\n${lines.join('\n')}`
}

/**
 * Recursively collect all files within a directory.
 * @param {string} rootDir
 * @param {string} targetDir
 * @returns {Promise<AssetFileEntry[]>}
 */
async function collectFilesInDir(rootDir, targetDir) {
  if (!existsSync(targetDir)) {
    return []
  }

  /** @type {AssetFileEntry[]} */
  const results = []
  const stack = [targetDir]

  while (stack.length > 0) {
    const currentDir = stack.pop()
    if (!currentDir) continue

    const entries = await readdir(currentDir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = join(currentDir, entry.name)
      if (entry.isDirectory()) {
        stack.push(fullPath)
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        const info = await stat(fullPath)
        if (info.isFile()) {
          results.push({
            path: relative(rootDir, fullPath).replaceAll('\\', '/'),
            size: info.size,
          })
        }
      }
    }
  }

  return results
}

/**
 * Collect files across all OpenNext static asset directories.
 * @param {string} rootDir
 * @param {readonly string[]} [relativeDirs]
 * @returns {Promise<AssetFileEntry[]>}
 */
export async function collectOpenNextAssets(rootDir, relativeDirs = ASSET_CHECK_DIRS) {
  /** @type {AssetFileEntry[]} */
  const files = []
  for (const relDir of relativeDirs) {
    const collected = await collectFilesInDir(rootDir, join(rootDir, relDir))
    files.push(...collected)
  }
  return files
}

/**
 * Remove .open-next/cache/__fetch and fail if any remaining asset exceeds maxBytes.
 * @param {string} [rootDir]
 * @param {number} [maxBytes]
 * @returns {Promise<{ removedFetchCache: boolean, checkedCount: number }>}
 */
export async function cleanAndCheckOpenNextAssets(
  rootDir = process.cwd(),
  maxBytes = MAX_ASSET_SIZE_BYTES,
) {
  const fetchCacheDir = join(rootDir, '.open-next', 'cache', '__fetch')
  let removedFetchCache = false

  if (existsSync(fetchCacheDir)) {
    await rm(fetchCacheDir, { recursive: true })
    removedFetchCache = true
    console.log('Removed .open-next/cache/__fetch (too large for static assets)')
  } else {
    console.log('No __fetch cache to remove.')
  }

  const files = await collectOpenNextAssets(rootDir)
  const oversized = findOversizedAssets(files, maxBytes)
  if (oversized.length > 0) {
    throw new Error(formatOversizedAssetsError(oversized, maxBytes))
  }

  console.log(
    `Verified ${files.length} OpenNext asset/cache file(s) are within the ${(maxBytes / (1024 * 1024)).toFixed(0)}MiB limit.`,
  )
  return { removedFetchCache, checkedCount: files.length }
}

const isMainModule =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMainModule) {
  try {
    await cleanAndCheckOpenNextAssets()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
