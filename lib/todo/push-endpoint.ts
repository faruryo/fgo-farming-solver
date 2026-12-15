export const MAX_PUSH_ENDPOINT_LENGTH = 2048
export const MIN_PUSH_KEY_LENGTH = 16
export const MAX_P256DH_LENGTH = 256
export const MAX_AUTH_LENGTH = 64

export interface PushSubscriptionBody {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
}

const ALLOWED_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
])

const ALLOWED_SUFFIX_HOSTS = ['.push.apple.com', '.notify.windows.com'] as const

const IPV4_LITERAL_PATTERN = /^\d+\.\d+\.\d+\.\d+$/
const BASE64_OR_BASE64URL_PATTERN = /^(?:[A-Za-z0-9+/]+|[A-Za-z0-9_-]+)={0,2}$/

const hasDisallowedEndpointChar = (value: string): boolean => {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x20 || code === 0x5c || code === 0x7f) {
      return true
    }
  }
  return false
}

const isIpLiteral = (hostname: string): boolean =>
  hostname.startsWith('[') ||
  hostname.endsWith(']') ||
  IPV4_LITERAL_PATTERN.test(hostname)

const isAllowedPushHost = (hostname: string): boolean => {
  if (
    hostname.length === 0 ||
    hostname.endsWith('.') ||
    isIpLiteral(hostname)
  ) {
    return false
  }
  if (ALLOWED_EXACT_HOSTS.has(hostname)) {
    return true
  }
  return ALLOWED_SUFFIX_HOSTS.some((suffix) => {
    if (!hostname.endsWith(suffix)) return false
    const subdomain = hostname.slice(0, -suffix.length)
    return (
      subdomain.length > 0 &&
      !subdomain.startsWith('.') &&
      !subdomain.endsWith('.') &&
      !subdomain.includes('..')
    )
  })
}

/**
 * Validates that a Web Push subscription endpoint is an HTTPS URL on a known
 * browser push service host with no embedded credentials, no custom port,
 * no IP literal host, no backslash/control/whitespace characters, and bounded length.
 */
export const isValidPushEndpoint = (endpoint: unknown): endpoint is string => {
  if (
    typeof endpoint !== 'string' ||
    endpoint.length === 0 ||
    endpoint.length > MAX_PUSH_ENDPOINT_LENGTH ||
    hasDisallowedEndpointChar(endpoint)
  ) {
    return false
  }

  let parsed: URL
  try {
    parsed = new URL(endpoint)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  if (parsed.username !== '' || parsed.password !== '') return false
  if (parsed.port !== '') return false

  return isAllowedPushHost(parsed.hostname.toLowerCase())
}

/**
 * Validates a Web Push encryption key (`p256dh` or `auth`) as a bounded-length
 * standard Base64 or base64url string (without mixing alphabets).
 */
export const isValidPushKey = (
  value: unknown,
  maxLength: number,
): value is string => {
  if (typeof value !== 'string') return false
  if (value.length < MIN_PUSH_KEY_LENGTH || value.length > maxLength)
    return false
  if (!BASE64_OR_BASE64URL_PATTERN.test(value)) return false
  if (value.includes('=')) {
    return value.length % 4 === 0
  }
  return value.length % 4 !== 1
}

export const isValidPushSubscriptionBody = (
  body: unknown,
): body is PushSubscriptionBody => {
  if (typeof body !== 'object' || body === null) return false
  const candidate = body as Record<string, unknown>
  if (!isValidPushEndpoint(candidate.endpoint)) return false
  if (typeof candidate.keys !== 'object' || candidate.keys === null)
    return false
  const keys = candidate.keys as Record<string, unknown>
  return (
    isValidPushKey(keys.p256dh, MAX_P256DH_LENGTH) &&
    isValidPushKey(keys.auth, MAX_AUTH_LENGTH)
  )
}
