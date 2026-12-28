// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOUD_SYNC_KEYS, STORAGE_KEYS, eventShopInputsKey } from '../constants/storage-keys'
import {
  MAX_EVENT_SHOP_KEYS,
  isQuotaExceededError,
  pruneEventShopKeys,
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
  selectEventShopKeysToEvict,
} from './safe-storage'

const createQuotaError = (): DOMException =>
  new DOMException('Storage quota exceeded', 'QuotaExceededError')

describe('isQuotaExceededError', () => {
  it('detects standard QuotaExceededError and browser-specific variants', () => {
    expect(isQuotaExceededError(createQuotaError())).toBe(true)
    expect(isQuotaExceededError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true)
    expect(isQuotaExceededError({ code: 22 })).toBe(true)
    expect(isQuotaExceededError({ code: 1014 })).toBe(true)
  })

  it('returns false for non-quota errors and primitives', () => {
    expect(isQuotaExceededError(new DOMException('Access denied', 'SecurityError'))).toBe(false)
    expect(isQuotaExceededError(new Error('generic'))).toBe(false)
    expect(isQuotaExceededError(null)).toBe(false)
    expect(isQuotaExceededError('QuotaExceededError')).toBe(false)
  })
})

describe('selectEventShopKeysToEvict', () => {
  it('sorts numerically (not lexicographically) and keeps the maxKeep highest event IDs', () => {
    const keys = [
      eventShopInputsKey(100),
      eventShopInputsKey(2),
      eventShopInputsKey(9),
      eventShopInputsKey(10),
      STORAGE_KEYS.MATERIAL,
      STORAGE_KEYS.LOCAL_METADATA,
    ]
    expect(selectEventShopKeysToEvict(keys, 2)).toEqual([
      eventShopInputsKey(2),
      eventShopInputsKey(9),
    ])
  })

  it('preserves excludeKey even when it is older than the top maxKeep IDs', () => {
    const keys = [
      eventShopInputsKey(1),
      eventShopInputsKey(2),
      eventShopInputsKey(3),
      eventShopInputsKey(4),
    ]
    expect(selectEventShopKeysToEvict(keys, 2, eventShopInputsKey(1))).toEqual([
      eventShopInputsKey(2),
    ])
  })

  it('evicts malformed event shop suffixes first', () => {
    const keys = [
      `${STORAGE_KEYS.EVENTS_SHOP_INPUTS_PREFIX}invalid`,
      eventShopInputsKey(10),
      eventShopInputsKey(20),
    ]
    expect(selectEventShopKeysToEvict(keys, 2)).toEqual([
      `${STORAGE_KEYS.EVENTS_SHOP_INPUTS_PREFIX}invalid`,
    ])
  })

  it('never selects CLOUD_SYNC_KEYS or device sync metadata keys even when maxKeep is 0', () => {
    const protectedKeys: string[] = [
      ...CLOUD_SYNC_KEYS,
      STORAGE_KEYS.LOCAL_METADATA,
      STORAGE_KEYS.AUTO_SYNC,
      STORAGE_KEYS.PUSH_ENABLED,
    ]
    const allKeys = [...protectedKeys, eventShopInputsKey(80001), eventShopInputsKey(80002)]
    expect(selectEventShopKeysToEvict(allKeys, 0)).toEqual([
      eventShopInputsKey(80001),
      eventShopInputsKey(80002),
    ])
  })
})

describe('safe-storage runtime operations', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reads, writes, and removes items normally', () => {
    expect(safeSetItem('test/key', 'hello')).toEqual({ ok: true, evicted: 0 })
    expect(safeGetItem('test/key')).toBe('hello')
    expect(safeRemoveItem('test/key')).toBe(true)
    expect(safeGetItem('test/key')).toBeNull()
  })

  it('proactively retains the 20 highest event IDs when writing more than 20 event shop keys', () => {
    for (let id = 1; id <= MAX_EVENT_SHOP_KEYS + 5; id += 1) {
      const result = safeSetItem(eventShopInputsKey(id), JSON.stringify({ id }))
      expect(result.ok).toBe(true)
    }

    const remainingShopKeys: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)
      if (k?.startsWith(STORAGE_KEYS.EVENTS_SHOP_INPUTS_PREFIX)) {
        remainingShopKeys.push(k)
      }
    }

    expect(remainingShopKeys).toHaveLength(MAX_EVENT_SHOP_KEYS)
    for (let id = 1; id <= 5; id += 1) {
      expect(localStorage.getItem(eventShopInputsKey(id))).toBeNull()
    }
    for (let id = 6; id <= MAX_EVENT_SHOP_KEYS + 5; id += 1) {
      expect(localStorage.getItem(eventShopInputsKey(id))).toBe(JSON.stringify({ id }))
    }
  })

  it('evicts oldest event shop keys on QuotaExceededError, retries once, and never throws', () => {
    localStorage.setItem(STORAGE_KEYS.MATERIAL, '{"1":{}}')
    localStorage.setItem(STORAGE_KEYS.LOCAL_METADATA, '{"deviceId":"d1"}')
    localStorage.setItem(STORAGE_KEYS.AUTO_SYNC, 'true')
    localStorage.setItem(STORAGE_KEYS.PUSH_ENABLED, 'true')
    localStorage.setItem(eventShopInputsKey(80100), '{"old":1}')
    localStorage.setItem(eventShopInputsKey(80200), '{"old":2}')

    const originalSetItem = Storage.prototype.setItem
    let attempts = 0
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      attempts += 1
      if (attempts === 1) {
        throw createQuotaError()
      }
      return originalSetItem.call(this, k, v)
    })

    const result = safeSetItem(STORAGE_KEYS.POSSESSION, '{"100":5}')

    expect(result).toEqual({ ok: true, evicted: 2 })
    expect(attempts).toBe(2)
    expect(localStorage.getItem(STORAGE_KEYS.POSSESSION)).toBe('{"100":5}')
    expect(localStorage.getItem(eventShopInputsKey(80100))).toBeNull()
    expect(localStorage.getItem(eventShopInputsKey(80200))).toBeNull()
    expect(localStorage.getItem(STORAGE_KEYS.MATERIAL)).toBe('{"1":{}}')
    expect(localStorage.getItem(STORAGE_KEYS.LOCAL_METADATA)).toBe('{"deviceId":"d1"}')
    expect(localStorage.getItem(STORAGE_KEYS.AUTO_SYNC)).toBe('true')
    expect(localStorage.getItem(STORAGE_KEYS.PUSH_ENABLED)).toBe('true')
  })

  it('returns { ok: false, evicted } and logs warning without throwing when retry also hits QuotaExceededError', () => {
    localStorage.setItem(eventShopInputsKey(80100), '{"old":1}')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw createQuotaError()
    })

    const result = safeSetItem(STORAGE_KEYS.POSSESSION, '{"100":5}')

    expect(result).toEqual({ ok: false, evicted: 1 })
    expect(setItemSpy).toHaveBeenCalledTimes(2)
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  it('does not evict keys on non-quota storage errors like SecurityError', () => {
    localStorage.setItem(eventShopInputsKey(80100), '{"keep":true}')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Access denied', 'SecurityError')
    })

    const result = safeSetItem(STORAGE_KEYS.POSSESSION, '{"100":5}')

    expect(result).toEqual({ ok: false, evicted: 0 })
    expect(localStorage.getItem(eventShopInputsKey(80100))).toBe('{"keep":true}')
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  it('pruneEventShopKeys removes oldest entries and returns evicted count', () => {
    localStorage.setItem(eventShopInputsKey(10), 'a')
    localStorage.setItem(eventShopInputsKey(2), 'b')
    localStorage.setItem(eventShopInputsKey(30), 'c')
    localStorage.setItem(STORAGE_KEYS.MATERIAL, 'keep')

    const evicted = pruneEventShopKeys({ maxKeep: 1 })

    expect(evicted).toBe(2)
    expect(localStorage.getItem(eventShopInputsKey(2))).toBeNull()
    expect(localStorage.getItem(eventShopInputsKey(10))).toBeNull()
    expect(localStorage.getItem(eventShopInputsKey(30))).toBe('c')
    expect(localStorage.getItem(STORAGE_KEYS.MATERIAL)).toBe('keep')
  })

  it('safeGetItem and safeRemoveItem catch storage errors without throwing', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError')
    })

    expect(safeGetItem('any')).toBeNull()
    expect(safeRemoveItem('any')).toBe(false)
    expect(warnSpy).toHaveBeenCalledTimes(2)
  })
})
