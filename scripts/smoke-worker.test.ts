import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SMOKE_ROUTES,
  evaluateSmokeResults,
  extractWranglerErrors,
  formatSmokeFailure,
} from './smoke-worker.mjs'

describe('extractWranglerErrors', () => {
  it('returns empty array when logs contain no wrangler error lines', () => {
    const logs = [
      '[wrangler:info] Ready on http://localhost:8787',
      '[wrangler:info] GET / 200 OK (42ms)',
      'StaticAssetsIncrementalCache: Failed to set to read-only cache',
    ].join('\n')
    expect(extractWranglerErrors(logs)).toEqual([])
  })

  it('captures [wrangler:error] lines such as Worker 1101 loadManifest failures', () => {
    const logs = [
      '[wrangler:info] Ready on http://localhost:8787',
      '[wrangler:error] Error: Unexpected loadManifest(/.next/server/preview-props.json) call!',
      '[wrangler:info] GET / 500 Internal Server Error (3882ms)',
    ].join('\n')
    expect(extractWranglerErrors(logs)).toEqual([
      '[wrangler:error] Error: Unexpected loadManifest(/.next/server/preview-props.json) call!',
    ])
  })
})

describe('evaluateSmokeResults', () => {
  it('passes when all routes return expected status codes and logs have no wrangler errors', () => {
    const results = DEFAULT_SMOKE_ROUTES.map((route) => ({
      path: route.path,
      status: 200,
      maxStatus: route.maxStatus,
      durationMs: 50,
    }))
    expect(evaluateSmokeResults(results, '[wrangler:info] GET / 200 OK')).toEqual([])
  })

  it('fails when any route returns HTTP 500 or encounters a request error', () => {
    const results = [
      { path: '/', status: 500, maxStatus: 399, durationMs: 100 },
      { path: '/api/dashboard-meta', status: null, maxStatus: 399, durationMs: 100, error: 'timeout' },
      { path: '/servants/100100', status: 200, maxStatus: 499, durationMs: 100 },
    ]
    const failures = evaluateSmokeResults(results, '')
    expect(failures).toHaveLength(2)
    expect(failures[0]).toContain('/: unexpected HTTP status 500')
    expect(failures[1]).toContain('/api/dashboard-meta: request failed (timeout)')
  })

  it('fails when wrangler logs an uncaught exception even if HTTP status was 200', () => {
    const results = [{ path: '/', status: 200, maxStatus: 399, durationMs: 50 }]
    const failures = evaluateSmokeResults(
      results,
      '[wrangler:error] Error: Unexpected loadManifest(/.next/server/preview-props.json) call!',
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('Wrangler runtime exception:')
  })
})

describe('formatSmokeFailure', () => {
  it('includes all failure lines and wrangler logs', () => {
    const message = formatSmokeFailure(['/: unexpected HTTP status 500'], '[wrangler:error] boom')
    expect(message).toContain('Cloudflare Workers smoke test failed:')
    expect(message).toContain('/: unexpected HTTP status 500')
    expect(message).toContain('[wrangler:error] boom')
  })
})
