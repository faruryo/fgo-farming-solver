/**
 * Sync self-hosted OCR runtime (onnxruntime-web WASM/MJS) and pinned PP-OCRv6
 * models/dictionary into `public/ocr/` before `next dev` and `next build`.
 *
 * All synced assets are excluded from git via `.gitignore` and verified against
 * SHA-256 checksums and the Cloudflare Workers 25 MiB per-asset size cap.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MAX_ASSET_SIZE_BYTES } from './remove-fetch-cache.mjs'

export const OCR_MODELS_REPO = 'PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models'
export const OCR_MODELS_COMMIT = '60c7c79a407c434c4dee94221703fd3278471f57'

export const ORT_WASM_FILES = [
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.mjs',
]

/**
 * @typedef {{
 *   filename: string
 *   url: string
 *   sha256: string
 * }} OcrModelAsset
 */

/** @type {readonly OcrModelAsset[]} */
export const OCR_MODEL_ASSETS = [
  {
    filename: 'PP-OCRv6_small_det.ort',
    url: `https://media.githubusercontent.com/media/${OCR_MODELS_REPO}/${OCR_MODELS_COMMIT}/detection/ort/PP-OCRv6_small_det.ort`,
    sha256: 'c21be8d8268f0f45e2693b1d52432a290a56d008f6c1ff28b4baa7c35bab250e',
  },
  {
    filename: 'PP-OCRv6_small_rec.ort',
    url: `https://media.githubusercontent.com/media/${OCR_MODELS_REPO}/${OCR_MODELS_COMMIT}/recognition/ort/PP-OCRv6_small_rec.ort`,
    sha256: '40bccd9fa3ae2d14d724bf9d020c8f0edfc801489477b92f7449162a538366df',
  },
  {
    filename: 'ppocrv6_dict.txt',
    url: `https://raw.githubusercontent.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models/${OCR_MODELS_COMMIT}/recognition/ppocrv6_dict.txt`,
    sha256: '41557512862dfe31970cf22407742b629725461dd84c0d8771bde9c87c2202c8',
  },
]

/**
 * Compute lowercase hex SHA-256 digest of a Buffer or Uint8Array.
 * @param {Buffer | Uint8Array} data
 * @returns {string}
 */
export function computeSha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

/**
 * Verify that `data` matches `expectedSha256` (case-insensitive hex).
 * @param {Buffer | Uint8Array} data
 * @param {string} expectedSha256
 * @returns {boolean}
 */
export function verifySha256(data, expectedSha256) {
  return computeSha256(data) === expectedSha256.toLowerCase()
}

/**
 * Assert that a file size does not exceed the Cloudflare Workers per-asset limit.
 * @param {string} label
 * @param {number} sizeBytes
 * @param {number} [maxBytes]
 */
function assertWithinSizeLimit(label, sizeBytes, maxBytes = MAX_ASSET_SIZE_BYTES) {
  if (sizeBytes > maxBytes) {
    const sizeMiB = (sizeBytes / (1024 * 1024)).toFixed(2)
    const limitMiB = (maxBytes / (1024 * 1024)).toFixed(2)
    throw new Error(
      `OCR asset ${label} (${sizeMiB} MiB / ${sizeBytes} bytes) exceeds the ${limitMiB} MiB Workers static asset limit.`,
    )
  }
}

/**
 * Copy a local ORT runtime file if missing or different from the installed version.
 * @param {string} srcPath
 * @param {string} destPath
 * @param {string} filename
 * @returns {Promise<'copied' | 'up-to-date'>}
 */
async function syncLocalOrtFile(srcPath, destPath, filename) {
  if (!existsSync(srcPath)) {
    throw new Error(`Missing ONNX Runtime asset at ${srcPath}. Run pnpm install first.`)
  }
  const srcBytes = await readFile(srcPath)
  assertWithinSizeLimit(`public/ocr/ort/${filename}`, srcBytes.byteLength)

  if (existsSync(destPath)) {
    const destBytes = await readFile(destPath)
    if (destBytes.byteLength === srcBytes.byteLength && computeSha256(destBytes) === computeSha256(srcBytes)) {
      return 'up-to-date'
    }
  }

  await mkdir(dirname(destPath), { recursive: true })
  await copyFile(srcPath, destPath)
  return 'copied'
}

/**
 * Fetch, validate, and atomically write a single OCR model asset.
 * @param {OcrModelAsset} asset
 * @param {string} destPath
 * @param {typeof fetch} fetchImpl
 */
async function downloadVerifiedModel(asset, destPath, fetchImpl) {
  const response = await fetchImpl(asset.url)
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${asset.url}`)
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  assertWithinSizeLimit(`public/ocr/models/${asset.filename}`, bytes.byteLength)

  const actualSha256 = computeSha256(bytes)
  if (actualSha256 !== asset.sha256.toLowerCase()) {
    throw new Error(
      `SHA-256 mismatch for ${asset.filename}: expected ${asset.sha256}, got ${actualSha256}`,
    )
  }

  await mkdir(dirname(destPath), { recursive: true })
  const tempPath = `${destPath}.tmp-${process.pid}`
  await writeFile(tempPath, bytes)
  try {
    await rename(tempPath, destPath)
  } catch (renameError) {
    await rm(tempPath, { force: true })
    throw renameError
  }
}

/**
 * Download an OCR model asset with retries and verify its SHA-256 checksum before saving.
 * @param {OcrModelAsset} asset
 * @param {string} destPath
 * @param {typeof fetch} fetchImpl
 * @param {number} maxAttempts
 * @returns {Promise<'downloaded' | 'up-to-date'>}
 */
async function syncModelAsset(asset, destPath, fetchImpl, maxAttempts) {
  if (existsSync(destPath)) {
    const existing = await readFile(destPath)
    if (verifySha256(existing, asset.sha256)) {
      assertWithinSizeLimit(`public/ocr/models/${asset.filename}`, existing.byteLength)
      return 'up-to-date'
    }
  }

  let lastError = null
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await downloadVerifiedModel(asset, destPath, fetchImpl)
      return 'downloaded'
    } catch (error) {
      lastError = error
      const isChecksumError = error instanceof Error && error.message.startsWith('SHA-256 mismatch')
      if (isChecksumError || attempt === maxAttempts) {
        throw error
      }
    }
  }

  throw lastError
}

/**
 * Sync all ORT WASM and PP-OCRv6 model assets into `<rootDir>/public/ocr/`.
 * @param {{
 *   rootDir?: string
 *   fetchImpl?: typeof fetch
 *   maxAttempts?: number
 *   ortFiles?: readonly string[]
 *   modelAssets?: readonly OcrModelAsset[]
 * }} [options]
 * @returns {Promise<{ ortCopied: number, ortUpToDate: number, modelsDownloaded: number, modelsUpToDate: number }>}
 */
export async function syncOcrAssets(options = {}) {
  const {
    rootDir = process.cwd(),
    fetchImpl = fetch,
    maxAttempts = 3,
    ortFiles = ORT_WASM_FILES,
    modelAssets = OCR_MODEL_ASSETS,
  } = options

  const ortDistDir = join(rootDir, 'node_modules', 'onnxruntime-web', 'dist')
  const ortOutDir = join(rootDir, 'public', 'ocr', 'ort')
  const modelsOutDir = join(rootDir, 'public', 'ocr', 'models')

  let ortCopied = 0
  let ortUpToDate = 0
  for (const filename of ortFiles) {
    const status = await syncLocalOrtFile(
      join(ortDistDir, filename),
      join(ortOutDir, filename),
      filename,
    )
    if (status === 'copied') ortCopied += 1
    else ortUpToDate += 1
  }

  let modelsDownloaded = 0
  let modelsUpToDate = 0
  for (const asset of modelAssets) {
    const destPath = join(modelsOutDir, asset.filename)
    const status = await syncModelAsset(asset, destPath, fetchImpl, maxAttempts)
    if (status === 'downloaded') modelsDownloaded += 1
    else modelsUpToDate += 1
  }

  // Final size verification across all synced files
  for (const filename of ortFiles) {
    const info = await stat(join(ortOutDir, filename))
    assertWithinSizeLimit(`public/ocr/ort/${filename}`, info.size)
  }
  for (const asset of modelAssets) {
    const info = await stat(join(modelsOutDir, asset.filename))
    assertWithinSizeLimit(`public/ocr/models/${asset.filename}`, info.size)
  }

  console.log(
    `[sync-ocr-assets] ORT runtime: ${ortCopied} copied, ${ortUpToDate} up-to-date; models: ${modelsDownloaded} downloaded, ${modelsUpToDate} up-to-date.`,
  )
  return { ortCopied, ortUpToDate, modelsDownloaded, modelsUpToDate }
}

const isMainModule =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMainModule) {
  try {
    await syncOcrAssets()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
