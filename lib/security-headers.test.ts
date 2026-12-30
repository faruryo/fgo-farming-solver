import { describe, expect, it } from 'vitest'
import { buildContentSecurityPolicy, buildSecurityHeaders } from './security-headers.mjs'

const parseCsp = (csp: string): Map<string, string[]> => {
  const directives = new Map<string, string[]>()
  for (const rawDirective of csp.split(';')) {
    const trimmed = rawDirective.trim()
    if (!trimmed) continue
    const [name, ...values] = trimmed.split(/\s+/)
    directives.set(name, values)
  }
  return directives
}

describe('buildSecurityHeaders', () => {
  it('returns all required baseline security headers without COEP', () => {
    const headers = buildSecurityHeaders({ isDev: false })
    const byKey = new Map(headers.map((header) => [header.key.toLowerCase(), header.value]))

    expect(byKey.get('x-frame-options')).toBe('DENY')
    expect(byKey.get('x-content-type-options')).toBe('nosniff')
    expect(byKey.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(byKey.get('content-security-policy')).toBeTruthy()
    expect(byKey.has('cross-origin-embedder-policy')).toBe(false)
  })
})

describe('buildContentSecurityPolicy', () => {
  it('includes baseline hardening directives and required external allowlists in production', () => {
    const directives = parseCsp(buildContentSecurityPolicy({ isDev: false }))

    expect(directives.get('default-src')).toEqual(["'self'"])
    expect(directives.get('frame-ancestors')).toEqual(["'none'"])
    expect(directives.get('base-uri')).toEqual(["'self'"])
    expect(directives.get('object-src')).toEqual(["'none'"])
    expect(directives.get('form-action')).toEqual(["'self'", 'https://accounts.google.com'])

    const scriptSrc = directives.get('script-src') ?? []
    expect(scriptSrc).toContain("'self'")
    expect(scriptSrc).toContain("'unsafe-inline'")
    expect(scriptSrc).toContain("'wasm-unsafe-eval'")
    expect(scriptSrc).toContain('https://static.cloudflareinsights.com')
    expect(scriptSrc).not.toContain('https://cdn.jsdelivr.net')
    expect(scriptSrc).not.toContain("'unsafe-eval'")

    const imgSrc = directives.get('img-src') ?? []
    expect(imgSrc).toEqual(
      expect.arrayContaining([
        "'self'",
        'data:',
        'blob:',
        'https://static.atlasacademy.io',
        'https://assets.gamepress.gg',
        'https://lh3.googleusercontent.com',
      ]),
    )

    const connectSrc = directives.get('connect-src') ?? []
    expect(connectSrc).toEqual(
      expect.arrayContaining([
        "'self'",
        'blob:',
        'https://api.atlasacademy.io',
        'https://static.cloudflareinsights.com',
        'https://cloudflareinsights.com',
      ]),
    )
    expect(connectSrc).not.toContain('https://cdn.jsdelivr.net')
    expect(connectSrc).not.toContain('https://media.githubusercontent.com')
    expect(connectSrc).not.toContain('https://raw.githubusercontent.com')

    expect(directives.get('worker-src')).toEqual(["'self'", 'blob:'])
  })

  it('adds unsafe-eval only in development mode for Next.js dev tooling', () => {
    const devDirectives = parseCsp(buildContentSecurityPolicy({ isDev: true }))

    expect(devDirectives.get('script-src')).toContain("'unsafe-eval'")
    expect(devDirectives.get('frame-ancestors')).toEqual(["'none'"])
    expect(devDirectives.get('object-src')).toEqual(["'none'"])
  })
})
