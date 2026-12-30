import { describe, expect, it, vi } from 'vitest'

type JwtCallback = (params: {
  token: { sub?: string; name?: string }
  account?: { providerAccountId?: string } | null
}) => { sub?: string; name?: string }

type SessionCallback = (params: {
  session: { expires: string; user?: { name?: string; email?: string; id?: string } }
  token: { sub?: string }
}) => { expires: string; user: { name?: string; email?: string; id?: string } }

type CapturedAuthConfig = {
  callbacks: {
    jwt: JwtCallback
    session: SessionCallback
  }
  trustHost?: boolean
}

const captured = vi.hoisted(() => ({
  config: undefined as CapturedAuthConfig | undefined,
}))

vi.mock('next-auth', () => ({
  default: vi.fn((config: CapturedAuthConfig) => {
    captured.config = config
    return {
      handlers: { GET: vi.fn(), POST: vi.fn() },
      auth: vi.fn(),
      signIn: vi.fn(),
      signOut: vi.fn(),
    }
  }),
}))

vi.mock('next-auth/providers/google', () => ({
  default: vi.fn((options: unknown) => ({ id: 'google', options })),
}))

import { handlers, auth, signIn, signOut } from './auth'

describe('lib/auth NextAuth configuration', () => {
  it('exports NextAuth helpers and enables trustHost', () => {
    expect(handlers).toBeDefined()
    expect(auth).toBeDefined()
    expect(signIn).toBeDefined()
    expect(signOut).toBeDefined()
    expect(captured.config?.trustHost).toBe(true)
  })

  it('jwt callback maps account.providerAccountId to token.sub', () => {
    expect(captured.config).toBeDefined()
    if (!captured.config) return

    const token = { sub: 'random-uuid', name: 'Master' }
    const result = captured.config.callbacks.jwt({
      token,
      account: { providerAccountId: 'google-sub-12345' },
    })

    expect(result.sub).toBe('google-sub-12345')
    expect(result.name).toBe('Master')
  })

  it('jwt callback preserves existing token.sub when account is absent or lacks providerAccountId', () => {
    expect(captured.config).toBeDefined()
    if (!captured.config) return

    const withoutAccount = captured.config.callbacks.jwt({
      token: { sub: 'existing-sub' },
      account: null,
    })
    expect(withoutAccount.sub).toBe('existing-sub')

    const withoutProviderId = captured.config.callbacks.jwt({
      token: { sub: 'existing-sub-2' },
      account: {},
    })
    expect(withoutProviderId.sub).toBe('existing-sub-2')
  })

  it('session callback sets session.user.id from token.sub while preserving user fields', () => {
    expect(captured.config).toBeDefined()
    if (!captured.config) return

    const result = captured.config.callbacks.session({
      session: {
        expires: '2026-12-31T00:00:00.000Z',
        user: { name: 'Master', email: 'master@example.com' },
      },
      token: { sub: 'google-sub-12345' },
    })

    expect(result).toEqual({
      expires: '2026-12-31T00:00:00.000Z',
      user: {
        name: 'Master',
        email: 'master@example.com',
        id: 'google-sub-12345',
      },
    })
  })
})
