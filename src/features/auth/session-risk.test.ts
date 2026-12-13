import { describe, expect, test } from 'bun:test'
import { assessSessionRisks, isKnownDefaultToken, isLoopbackHost } from './session-risk'

const https = { protocol: 'https:', hostname: 'bao.example.com' }

describe('isKnownDefaultToken', () => {
  test('flags the well-known dev tokens', () => {
    expect(isKnownDefaultToken('dev-root-token')).toBe(true)
    expect(isKnownDefaultToken(' root ')).toBe(true)
  })

  test('does not flag real-looking tokens or absence', () => {
    expect(isKnownDefaultToken('hvs.CAESIJ3xK')).toBe(false)
    expect(isKnownDefaultToken(undefined)).toBe(false)
  })
})

describe('isLoopbackHost', () => {
  test.each(['localhost', '127.0.0.1', '127.9.9.9', '[::1]'])('treats %s as loopback', (host) => {
    expect(isLoopbackHost(host)).toBe(true)
  })

  test.each(['bao.example.com', '10.0.0.5', '127.0.0.1.evil.test'])(
    'treats %s as remote',
    (host) => {
      expect(isLoopbackHost(host)).toBe(false)
    },
  )
})

describe('assessSessionRisks', () => {
  test('is quiet for a scoped token over https', () => {
    expect(
      assessSessionRisks({
        token: 'hvs.abc',
        tokenInfo: { policies: ['default', 'developer'] },
        location: https,
      }),
    ).toEqual([])
  })

  test('flags a root-policy token', () => {
    const risks = assessSessionRisks({
      token: 'hvs.abc',
      tokenInfo: { policies: ['root'] },
      location: https,
    })
    expect(risks.map((r) => r.id)).toEqual(['root-token'])
    expect(risks[0]?.severity).toBe('critical')
  })

  test('puts the default-token warning ahead of the root-token one', () => {
    const risks = assessSessionRisks({
      token: 'dev-root-token',
      tokenInfo: { policies: ['root'] },
      location: https,
    })
    expect(risks.map((r) => r.id)).toEqual(['default-token', 'root-token'])
  })

  test('flags plain http on a non-loopback host but not on localhost', () => {
    const base = { token: 'hvs.abc', tokenInfo: { policies: ['default'] } }
    expect(
      assessSessionRisks({ ...base, location: { protocol: 'http:', hostname: 'bao.lan' } }).map(
        (r) => r.id,
      ),
    ).toEqual(['insecure-transport'])
    expect(
      assessSessionRisks({ ...base, location: { protocol: 'http:', hostname: 'localhost' } }),
    ).toEqual([])
  })

  test('works before token info has loaded', () => {
    expect(assessSessionRisks({ token: 'hvs.abc', tokenInfo: undefined, location: https })).toEqual(
      [],
    )
  })
})
