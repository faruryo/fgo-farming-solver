// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveProgressSnapshot } from '../progress/snapshot-client'
import { hasSelectedQuests, hasSubmittableItems, parseStoredDefaultPublic, submitSolve } from './submit-solve'

vi.mock('../progress/snapshot-client', () => ({
  saveProgressSnapshot: vi.fn().mockResolvedValue(undefined),
}))

describe('hasSubmittableItems', () => {
  it('is false for an empty string', () => {
    expect(hasSubmittableItems('')).toBe(false)
  })

  it('is false for a whitespace-only string', () => {
    expect(hasSubmittableItems('   ')).toBe(false)
  })

  it('is true for a non-empty items query', () => {
    expect(hasSubmittableItems('1a:3')).toBe(true)
  })
})

describe('parseStoredDefaultPublic', () => {
  it('returns true when stored is null (unset)', () => {
    expect(parseStoredDefaultPublic(null)).toBe(true)
  })

  it('returns boolean true when stored is "true"', () => {
    expect(parseStoredDefaultPublic('true')).toBe(true)
  })

  it('returns boolean false when stored is "false"', () => {
    expect(parseStoredDefaultPublic('false')).toBe(false)
  })

  it('returns true when stored is a string like "\\"false\\""', () => {
    expect(parseStoredDefaultPublic('"false"')).toBe(true)
  })

  it('returns true when stored is an object or invalid type', () => {
    expect(parseStoredDefaultPublic('{}')).toBe(true)
    expect(parseStoredDefaultPublic('123')).toBe(true)
  })

  it('returns true on malformed JSON', () => {
    expect(parseStoredDefaultPublic('{invalid')).toBe(true)
  })
})

describe('hasSelectedQuests', () => {
  it('is false for zero quests', () => {
    expect(hasSelectedQuests([])).toBe(false)
  })

  it('is true for one or more quests', () => {
    expect(hasSelectedQuests(['1A01'])).toBe(true)
  })
})

describe('submitSolve', () => {
  const push = vi.fn()
  const router = { push }

  beforeEach(() => {
    localStorage.clear()
    push.mockClear()
    vi.mocked(saveProgressSnapshot).mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('on success, writes farming/results, fires ls-sync, saves a progress snapshot, and navigates to the result page', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'abc-123', isPublic: true }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const onSync = vi.fn()
    window.addEventListener('ls-sync', onSync)

    const params = new URLSearchParams({ items: '1a:3', fields: 'id' })
    await submitSolve(params, router, true)

    expect(fetchMock).toHaveBeenCalledWith('/api/solve?items=1a%3A3&fields=id&isPublic=true')
    expect(localStorage.getItem('farming/results')).toBe('/farming/results/abc-123')
    expect(onSync).toHaveBeenCalledTimes(1)
    const event = onSync.mock.calls[0][0] as CustomEvent<{ key?: string }>
    expect(event.detail?.key).toBe('farming/results')
    expect(saveProgressSnapshot).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledWith('/farming/results/abc-123')

    window.removeEventListener('ls-sync', onSync)
  })

  it('does not save a progress snapshot when unauthenticated, but still navigates to the result page', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'abc-123', isPublic: true }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const params = new URLSearchParams({ items: '1a:3', fields: 'id' })
    await submitSolve(params, router, false)

    expect(saveProgressSnapshot).not.toHaveBeenCalled()
    expect(localStorage.getItem('farming/results')).toBe('/farming/results/abc-123')
    expect(push).toHaveBeenCalledWith('/farming/results/abc-123')
  })

  it('defaults isPublic=true when param is omitted, even if defaultPublic=false is in localStorage', async () => {
    localStorage.setItem('farming/defaultPublic', 'false')
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'abc-123', isPublic: true }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const params = new URLSearchParams({ items: '1a:3', fields: 'id' })
    await submitSolve(params, router, true)

    expect(fetchMock).toHaveBeenCalledWith('/api/solve?items=1a%3A3&fields=id&isPublic=true')
  })

  it('navigates to /500 when the response has no id (hasId guard fails)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ error: 'boom' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const params = new URLSearchParams({ items: '1a:3', fields: 'id' })
    await submitSolve(params, router, true)

    expect(localStorage.getItem('farming/results')).toBeNull()
    expect(push).toHaveBeenCalledWith('/500')
  })

  it('navigates to /500 when id is present but not a string', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 123 }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const params = new URLSearchParams({ items: '1a:3', fields: 'id' })
    await submitSolve(params, router, true)

    expect(push).toHaveBeenCalledWith('/500')
  })

  it('navigates to /500 when fetch returns HTTP 401', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: 'Unauthorized' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const params = new URLSearchParams({ items: '1a:3', fields: 'id', isPublic: 'false' })
    await submitSolve(params, router, true)

    expect(localStorage.getItem('farming/results')).toBeNull()
    expect(push).toHaveBeenCalledWith('/500')
  })

  it('fails closed when private was requested but response indicates isPublic: true', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 'abc-123', isPublic: true }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const params = new URLSearchParams({ items: '1a:3', fields: 'id', isPublic: 'false' })
    await submitSolve(params, router, true)

    expect(localStorage.getItem('farming/results')).toBeNull()
    expect(push).toHaveBeenCalledWith('/500')
  })

  it('still navigates to resultUrl when localStorage.setItem throws QuotaExceededError', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'quota-123', isPublic: true }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })
    const onSync = vi.fn()
    window.addEventListener('ls-sync', onSync)

    const params = new URLSearchParams({ items: '1a:3', fields: 'id' })
    await submitSolve(params, router, false)

    expect(push).toHaveBeenCalledWith('/farming/results/quota-123')
    expect(onSync).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalled()

    window.removeEventListener('ls-sync', onSync)
    setItemSpy.mockRestore()
    warnSpy.mockRestore()
  })
})
