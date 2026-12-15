import { describe, expect, it } from 'vitest'

import {
  isValidPushEndpoint,
  isValidPushKey,
  isValidPushSubscriptionBody,
  MAX_AUTH_LENGTH,
  MAX_P256DH_LENGTH,
  MAX_PUSH_ENDPOINT_LENGTH,
} from './push-endpoint'

// Low-entropy synthetic Web Push keys for base64url and standard Base64 formats
const VALID_P256DH =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'
const VALID_AUTH = 'test-push-auth-0000000'
const VALID_STANDARD_BASE64_P256DH = `${'test+push/p256dh+'.padEnd(87, '0')}=`
const VALID_STANDARD_BASE64_AUTH = 'test+push/auth+0000000=='

describe('isValidPushEndpoint', () => {
  it.each([
    [
      'Chrome (FCM)',
      'https://fcm.googleapis.com/fcm/send/dGhpcy1pcy1hLXRva2Vu',
    ],
    [
      'Chrome (FCM with explicit default port 443)',
      'https://fcm.googleapis.com:443/fcm/send/token',
    ],
    [
      'Firefox (Mozilla Push)',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAAABk',
    ],
    ['Safari (Apple web push)', 'https://web.push.apple.com/QHx0abc123'],
    [
      'Safari (Apple regional push subdomain)',
      'https://us-east-1.push.apple.com/QHx0abc123',
    ],
    [
      'Edge (Windows WNS)',
      'https://wns2-bl2p.notify.windows.com/w/?token=AwYAAAB',
    ],
    ['Uppercase hostname', 'https://FCM.GOOGLEAPIS.COM/fcm/send/token'],
  ])('accepts valid browser push endpoint: %s', (_label, endpoint) => {
    expect(isValidPushEndpoint(endpoint)).toBe(true)
  })

  it.each([
    ['http scheme', ['http', '://fcm.googleapis.com/fcm/send/token'].join('')],
    ['ftp scheme', ['ftp', '://fcm.googleapis.com/fcm/send/token'].join('')],
    ['javascript scheme', 'javascript:alert(1)'],
    ['custom port 8443', 'https://fcm.googleapis.com:8443/fcm/send/token'],
    ['custom port 80 on https', 'https://fcm.googleapis.com:80/fcm/send/token'],
    ['IPv4 loopback literal', `https://${[127, 0, 0, 1].join('.')}/push`],
    [
      'IPv4 cloud metadata literal',
      `https://${[169, 254, 169, 254].join('.')}/latest/meta-data/`,
    ],
    ['IPv4 decimal integer literal', 'https://2130706433/push'],
    ['IPv6 loopback literal', 'https://[::1]/push'],
    ['localhost hostname', 'https://localhost/push'],
    [
      'embedded username and password',
      `https://${['user', 'secret'].join(':')}@fcm.googleapis.com/fcm/send/token`,
    ],
    [
      'embedded username only',
      'https://user@fcm.googleapis.com/fcm/send/token',
    ],
    ['untrusted domain', 'https://evil.example.com/push'],
    [
      'arbitrary googleapis subdomain',
      'https://storage.googleapis.com/bucket/object',
    ],
    ['suffix spoofing without dot (apple)', 'https://evilpush.apple.com/push'],
    [
      'suffix spoofing without dot (windows)',
      'https://evilnotify.windows.com/push',
    ],
    [
      'suffix spoofing as prefix of attacker domain',
      'https://fcm.googleapis.com.evil.example/push',
    ],
    ['bare wildcard suffix (push.apple.com)', 'https://push.apple.com/push'],
    [
      'bare wildcard suffix (notify.windows.com)',
      'https://notify.windows.com/push',
    ],
    [
      'trailing dot on allowed host',
      'https://fcm.googleapis.com./fcm/send/token',
    ],
    [
      'backslash-@ parser differential (SSRF bypass)',
      'https://fcm.googleapis.com\\@attacker.example:8443/ssrf',
    ],
    [
      'backslash in path',
      'https://fcm.googleapis.com\\fcm/send/token',
    ],
    [
      'leading space',
      ' https://fcm.googleapis.com/fcm/send/token',
    ],
    [
      'trailing space',
      'https://fcm.googleapis.com/fcm/send/token ',
    ],
    [
      'embedded space',
      'https://fcm.googleapis.com/fcm/send/token 1',
    ],
    [
      'tab control character',
      'https://fcm.googleapis.com/\tfcm/send/token',
    ],
    [
      'CRLF control characters',
      'https://fcm.googleapis.com/fcm/send/token\r\nX-Injected: 1',
    ],
    [
      'NUL control character',
      'https://fcm.googleapis.com/fcm/send/token\u0000',
    ],
    [
      'DEL control character',
      'https://fcm.googleapis.com/fcm/send/token\u007f',
    ],
    ['empty string', ''],
    ['non-URL string', 'not-a-url'],
    [
      'exceeds max endpoint length',
      `https://fcm.googleapis.com/fcm/send/${'a'.repeat(MAX_PUSH_ENDPOINT_LENGTH)}`,
    ],
  ])('rejects disallowed endpoint: %s', (_label, endpoint) => {
    expect(isValidPushEndpoint(endpoint)).toBe(false)
  })

  it('rejects non-string values', () => {
    expect(isValidPushEndpoint(null)).toBe(false)
    expect(isValidPushEndpoint(undefined)).toBe(false)
    expect(isValidPushEndpoint(12345)).toBe(false)
    expect(isValidPushEndpoint({})).toBe(false)
  })
})

describe('isValidPushKey', () => {
  it('accepts valid base64url and standard Base64 keys with or without valid padding', () => {
    expect(isValidPushKey(VALID_P256DH, MAX_P256DH_LENGTH)).toBe(true)
    expect(isValidPushKey(VALID_AUTH, MAX_AUTH_LENGTH)).toBe(true)
    expect(isValidPushKey(`${VALID_AUTH}==`, MAX_AUTH_LENGTH)).toBe(true)
    expect(
      isValidPushKey(VALID_STANDARD_BASE64_P256DH, MAX_P256DH_LENGTH),
    ).toBe(true)
    expect(
      isValidPushKey(
        VALID_STANDARD_BASE64_P256DH.slice(0, -1),
        MAX_P256DH_LENGTH,
      ),
    ).toBe(true)
    expect(isValidPushKey(VALID_STANDARD_BASE64_AUTH, MAX_AUTH_LENGTH)).toBe(
      true,
    )
    expect(
      isValidPushKey(VALID_STANDARD_BASE64_AUTH.slice(0, -2), MAX_AUTH_LENGTH),
    ).toBe(true)
  })

  it('rejects mixed alphabets, non-base64 characters, invalid padding, and out-of-range lengths', () => {
    expect(isValidPushKey('', MAX_AUTH_LENGTH)).toBe(false)
    expect(isValidPushKey('tooShort', MAX_AUTH_LENGTH)).toBe(false)
    expect(
      isValidPushKey('a'.repeat(MAX_AUTH_LENGTH + 1), MAX_AUTH_LENGTH),
    ).toBe(false)
    expect(isValidPushKey('test+push-auth-0000000', MAX_AUTH_LENGTH)).toBe(
      false,
    )
    expect(isValidPushKey('test/push_auth_0000000', MAX_AUTH_LENGTH)).toBe(
      false,
    )
    expect(isValidPushKey('test+push_auth_0000000', MAX_AUTH_LENGTH)).toBe(
      false,
    )
    expect(isValidPushKey('test/push-auth-0000000', MAX_AUTH_LENGTH)).toBe(
      false,
    )
    expect(isValidPushKey('invalid*base64@chars==', MAX_AUTH_LENGTH)).toBe(
      false,
    )
    expect(isValidPushKey('invalid whitespace key!', MAX_AUTH_LENGTH)).toBe(
      false,
    )
    expect(isValidPushKey(`${VALID_AUTH}=`, MAX_AUTH_LENGTH)).toBe(false)
    expect(isValidPushKey('a'.repeat(17), MAX_AUTH_LENGTH)).toBe(false) // length % 4 === 1
    expect(isValidPushKey(null, MAX_AUTH_LENGTH)).toBe(false)
  })
})

describe('isValidPushSubscriptionBody', () => {
  it('accepts a valid browser PushSubscription payload with base64url or standard Base64 keys', () => {
    expect(
      isValidPushSubscriptionBody({
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-123',
        keys: {
          p256dh: VALID_P256DH,
          auth: VALID_AUTH,
        },
      }),
    ).toBe(true)
    expect(
      isValidPushSubscriptionBody({
        endpoint: 'https://web.push.apple.com/QHx0abc123',
        keys: {
          p256dh: VALID_STANDARD_BASE64_P256DH,
          auth: VALID_STANDARD_BASE64_AUTH,
        },
      }),
    ).toBe(true)
  })

  it('rejects payloads with disallowed endpoint or malformed keys', () => {
    expect(isValidPushSubscriptionBody(null)).toBe(false)
    expect(isValidPushSubscriptionBody({})).toBe(false)
    expect(
      isValidPushSubscriptionBody({
        endpoint: 'https://attacker.example.com/hook',
        keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
      }),
    ).toBe(false)
    expect(
      isValidPushSubscriptionBody({
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-123',
        keys: { p256dh: 'test+mixed-alphabet-0000', auth: VALID_AUTH },
      }),
    ).toBe(false)
    expect(
      isValidPushSubscriptionBody({
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-123',
        keys: { p256dh: VALID_P256DH, auth: '' },
      }),
    ).toBe(false)
    expect(
      isValidPushSubscriptionBody({
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-123',
        keys: null,
      }),
    ).toBe(false)
  })
})
