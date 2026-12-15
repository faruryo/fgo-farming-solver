/**
 * Baseline HTTP security headers applied to all Next.js routes via `next.config.js`.
 *
 * Keeps COEP disabled intentionally because `onnxruntime-web` runs in single-threaded
 * WASM mode without cross-origin isolation (see `next.config.js` and `ocr-engine.ts`).
 */

/**
 * @typedef {{ isDev?: boolean }} SecurityHeaderOptions
 * @typedef {{ key: string, value: string }} SecurityHeader
 */

/**
 * @param {SecurityHeaderOptions} [options]
 * @returns {string}
 */
export function buildContentSecurityPolicy(options = {}) {
  const { isDev = false } = options
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    "'wasm-unsafe-eval'",
    ...(isDev ? ["'unsafe-eval'"] : []),
    'https://static.cloudflareinsights.com',
    'https://cdn.jsdelivr.net',
  ]

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self' https://accounts.google.com",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://static.atlasacademy.io https://assets.gamepress.gg https://lh3.googleusercontent.com",
    "font-src 'self' data:",
    "connect-src 'self' blob: https://api.atlasacademy.io https://static.cloudflareinsights.com https://cloudflareinsights.com https://cdn.jsdelivr.net https://media.githubusercontent.com https://raw.githubusercontent.com",
    "worker-src 'self' blob:",
  ]

  return directives.join('; ')
}

/**
 * @param {SecurityHeaderOptions} [options]
 * @returns {SecurityHeader[]}
 */
export function buildSecurityHeaders(options = {}) {
  return [
    {
      key: 'Content-Security-Policy',
      value: buildContentSecurityPolicy(options),
    },
    {
      key: 'X-Frame-Options',
      value: 'DENY',
    },
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
  ]
}
