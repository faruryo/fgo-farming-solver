import { getHash } from './get-hash'
import { readJson } from './read-json'

const EDGE_CACHE_TTL_SECONDS = 1800

type EdgeCache = {
  match: (request: Request | string) => Promise<Response | undefined>
  put: (request: Request | string, response: Response) => Promise<void>
}

const getDefaultEdgeCache = (): EdgeCache | null => {
  try {
    if (typeof caches === 'undefined') return null
    const defaultCache = (caches as unknown as { default?: EdgeCache }).default
    if (
      defaultCache &&
      typeof defaultCache.match === 'function' &&
      typeof defaultCache.put === 'function'
    ) {
      return defaultCache
    }
    return null
  } catch {
    return null
  }
}

const getExecutionWaitUntil = async (): Promise<
  ((promise: Promise<unknown>) => void) | null
> => {
  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare')
    const context = getCloudflareContext()
    const ctx = context?.ctx
    if (ctx && typeof ctx.waitUntil === 'function') {
      return (promise: Promise<unknown>) => ctx.waitUntil(promise)
    }
  } catch {
    // getCloudflareContext is unavailable outside Cloudflare Workers runtime
  }
  return null
}

const buildCacheableResponse = (
  cloned: Response | null,
  data: unknown
): Response => {
  if (cloned) {
    const headers = new Headers(cloned.headers)
    headers.set('Cache-Control', `public, max-age=${EDGE_CACHE_TTL_SECONDS}`)
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json; charset=utf-8')
    }
    headers.delete('Set-Cookie')
    return new Response(cloned.body, {
      status: cloned.status || 200,
      statusText: cloned.statusText,
      headers,
    })
  }
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
    },
  })
}

const writeToEdgeCache = async (
  cache: EdgeCache,
  cacheKey: Request,
  response: Response
): Promise<void> => {
  const putPromise = Promise.resolve()
    .then(() => cache.put(cacheKey, response))
    .catch(() => {
      // Silently ignore cache write failures
    })
  const waitUntil = await getExecutionWaitUntil()
  if (waitUntil) {
    try {
      waitUntil(putPromise)
      return
    } catch {
      // Fall back to awaiting directly if waitUntil throws
    }
  }
  await putPromise
}

const fetchJsonWithEdgeCache = async <T>(url: string): Promise<T> => {
  let cache: EdgeCache | null = getDefaultEdgeCache()
  const cacheKey = cache ? new Request(url, { method: 'GET' }) : null

  if (cache && cacheKey) {
    try {
      const cached = await cache.match(cacheKey)
      if (cached) {
        return (await cached.json()) as T
      }
    } catch {
      // Edge cache read failed — fall back to direct upstream fetch
      cache = null
    }
  }

  let cloned: Response | null = null
  try {
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`Fetch failed with status ${response.status}`)
    }
    cloned =
      cache && typeof response.clone === 'function' ? response.clone() : null
    const data = (await response.json()) as T
    if (cache && cacheKey) {
      await writeToEdgeCache(
        cache,
        cacheKey,
        buildCacheableResponse(cloned, data)
      )
    }
    return data
  } catch (e) {
    if (cloned?.body) {
      await cloned.body.cancel().catch(() => {})
    }
    console.error(`Fetch failed for ${url}:`, e)
    throw e
  }
}

const fetchAndWriteJson = async <T>(
  url: string,
  hash: string,
  hashPath: string,
  cachePath: string
) => {
  const fsMod = await new Function('r', `
    if (typeof r === 'function') {
      try {
        var fs = r("fs");
        return fs.promises || fs;
      } catch (e) {}
    }
    try {
      return import("fs");
    } catch (e) {
      return null;
    }
  `)(typeof require !== 'undefined' ? require : undefined)
  const fs = fsMod?.default?.promises || fsMod?.promises || fsMod

  const pathMod = await new Function('r', `
    if (typeof r === 'function') {
      try {
        return r("path");
      } catch (e) {}
    }
    try {
      return import("path");
    } catch (e) {
      return null;
    }
  `)(typeof require !== 'undefined' ? require : undefined)
  const path = pathMod?.default || pathMod
  console.log(`fetching ${url}`)
  const res = await fetch(url)
  const text = await res.text()
  await fs
    .mkdir(path.dirname(hashPath), { recursive: true })
    .catch((e: unknown) => console.error(e))
  fs.writeFile(hashPath, hash, 'utf-8').catch((e: unknown) => console.error(e))
  fs.writeFile(cachePath, text, 'utf-8').catch((e: unknown) => console.error(e))
  return JSON.parse(text) as T
}
export const fetchJsonWithCache = async <T>(url: string) => {
  const isBrowser = typeof window !== 'undefined'

  // In browser — just fetch directly without checking filesystem
  if (isBrowser) {
    return fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Fetch failed with status ${r.status}`)
        return r.json<T>()
      })
      .catch((e) => {
        console.error(`Fetch failed for ${url}:`, e)
        throw e
      })
  }

  const { canAccessFs } = await import('./data-source')
  const hasFs = await canAccessFs()

  // In edge/cloudflare/prod (no fs) — use Cloudflare Cache API read-through with fetch fallback
  if (!hasFs) {
    return fetchJsonWithEdgeCache<T>(url)
  }

  // Dev with filesystem access — use disk cache
  const pathMod = await new Function('r', `
    if (typeof r === 'function') {
      try {
        return r("path");
      } catch (e) {}
    }
    try {
      return import("path");
    } catch (e) {
      return null;
    }
  `)(typeof require !== 'undefined' ? require : undefined)
  const path = pathMod?.default || pathMod
  const cacheDir = path.resolve('.next/cache/atlasacademy')
  const stem = path.basename(url, '.json')
  const hashPath = path.resolve(cacheDir, `${stem}.hash.txt`)
  const cachePath = path.resolve(cacheDir, `${stem}.json`)

  const fsMod = await new Function('r', `
    if (typeof r === 'function') {
      try {
        var fs = r("fs");
        return fs.promises || fs;
      } catch (e) {}
    }
    try {
      return import("fs");
    } catch (e) {
      return null;
    }
  `)(typeof require !== 'undefined' ? require : undefined)
  const fs = fsMod?.default?.promises || fsMod?.promises || fsMod

  const [hash, localHash] = await Promise.all([
    getHash().catch(() => null),
    fs.readFile(hashPath, 'utf-8').catch(() => null),
  ])

  if (hash !== null && localHash === hash) {
    return readJson<T>(cachePath).catch(() =>
      fetchAndWriteJson<T>(url, hash, hashPath, cachePath)
    )
  }

  return fetchAndWriteJson<T>(url, hash ?? '', hashPath, cachePath).catch(async (e: unknown) => {
    const stale = await readJson<T>(cachePath).catch(() => null)
    if (stale !== null) {
      console.warn(`Network unavailable for ${url}, using stale cache`)
      return stale
    }
    console.error(`fetchJsonWithCache for ${url} failed:`, e)
    throw e
  })
}
