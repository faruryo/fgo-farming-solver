import { STORAGE_KEYS } from '../constants/storage-keys'

export const MAX_EVENT_SHOP_KEYS = 20

export interface SafeSetItemResult {
  ok: boolean
  evicted: number
}

export interface PruneEventShopOptions {
  maxKeep?: number
  excludeKey?: string
  storage?: Storage
}

const resolveStorage = (storage?: Storage): Storage | null => {
  if (storage !== undefined) return storage
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export const isQuotaExceededError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { name?: unknown; code?: unknown }
  return (
    candidate.name === 'QuotaExceededError' ||
    candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    candidate.code === 22 ||
    candidate.code === 1014
  )
}

const parseEventShopId = (key: string): number => {
  const suffix = key.slice(STORAGE_KEYS.EVENTS_SHOP_INPUTS_PREFIX.length)
  if (!/^\d+$/.test(suffix)) return Number.NEGATIVE_INFINITY
  const parsed = Number(suffix)
  return Number.isSafeInteger(parsed) ? parsed : Number.NEGATIVE_INFINITY
}

/**
 * Pure selection of `events/shopInputs/<eventId>` keys to evict, sorted by
 * ascending numeric event ID. Keeps the `maxKeep` highest event IDs plus
 * `excludeKey` (if given). Non-shop keys are never returned.
 */
export const selectEventShopKeysToEvict = (
  allKeys: readonly string[],
  maxKeep: number,
  excludeKey?: string,
): string[] => {
  const prefix = STORAGE_KEYS.EVENTS_SHOP_INPUTS_PREFIX
  const shopEntries = allKeys
    .filter((key) => key.startsWith(prefix))
    .map((key) => ({ key, id: parseEventShopId(key) }))
    .sort((a, b) => (a.id !== b.id ? a.id - b.id : a.key.localeCompare(b.key)))

  const keepCount = Math.max(0, Math.floor(maxKeep))
  const keepSet = new Set<string>(
    keepCount > 0 ? shopEntries.slice(-keepCount).map((entry) => entry.key) : [],
  )
  if (excludeKey !== undefined) {
    keepSet.add(excludeKey)
  }

  return shopEntries.filter((entry) => !keepSet.has(entry.key)).map((entry) => entry.key)
}

const collectStorageKeys = (storage: Storage): string[] => {
  const keys: string[] = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (key !== null) keys.push(key)
    }
  } catch (error) {
    console.warn('Failed to enumerate localStorage keys', error)
  }
  return keys
}

export const safeGetItem = (key: string, storage?: Storage): string | null => {
  const target = resolveStorage(storage)
  if (!target) return null
  try {
    return target.getItem(key)
  } catch (error) {
    console.warn(`Failed to read localStorage key "${key}"`, error)
    return null
  }
}

export const safeRemoveItem = (key: string, storage?: Storage): boolean => {
  const target = resolveStorage(storage)
  if (!target) return false
  try {
    target.removeItem(key)
    return true
  } catch (error) {
    console.warn(`Failed to remove localStorage key "${key}"`, error)
    return false
  }
}

export const pruneEventShopKeys = (options: PruneEventShopOptions = {}): number => {
  const target = resolveStorage(options.storage)
  if (!target) return 0
  const maxKeep = options.maxKeep ?? MAX_EVENT_SHOP_KEYS
  const toEvict = selectEventShopKeysToEvict(collectStorageKeys(target), maxKeep, options.excludeKey)
  let evicted = 0
  for (const key of toEvict) {
    if (safeRemoveItem(key, target)) {
      evicted += 1
    }
  }
  return evicted
}

export const safeSetItem = (
  key: string,
  value: string,
  storage?: Storage,
): SafeSetItemResult => {
  const target = resolveStorage(storage)
  if (!target) return { ok: false, evicted: 0 }

  try {
    target.setItem(key, value)
    const evicted = key.startsWith(STORAGE_KEYS.EVENTS_SHOP_INPUTS_PREFIX)
      ? pruneEventShopKeys({ maxKeep: MAX_EVENT_SHOP_KEYS, excludeKey: key, storage: target })
      : 0
    return { ok: true, evicted }
  } catch (error) {
    if (!isQuotaExceededError(error)) {
      console.warn(`Failed to write localStorage key "${key}"`, error)
      return { ok: false, evicted: 0 }
    }

    const evicted = pruneEventShopKeys({ maxKeep: 0, excludeKey: key, storage: target })
    if (evicted > 0) {
      try {
        target.setItem(key, value)
        return { ok: true, evicted }
      } catch (retryError) {
        console.warn(`Failed to write localStorage key "${key}" after evicting ${evicted} event shop keys`, retryError)
        return { ok: false, evicted }
      }
    }

    console.warn(`localStorage quota exceeded while writing key "${key}"`, error)
    return { ok: false, evicted: 0 }
  }
}
