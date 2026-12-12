/**
 * Returns true when a cached entry recorded at `cachedAt` is still within `ttlMs`
 * relative to `now`.
 */
export const isCacheFresh = (
  cachedAt: number | null,
  ttlMs: number,
  now: number,
): boolean => cachedAt !== null && now - cachedAt < ttlMs
