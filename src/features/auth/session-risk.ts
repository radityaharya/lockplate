import type { TokenSelf } from '@/lib/openbao/schemas'

export type SessionRiskId = 'default-token' | 'root-token' | 'insecure-transport'

export interface SessionRisk {
  id: SessionRiskId
  severity: 'critical' | 'warning'
  title: string
  detail: string
}

/**
 * Well-known tokens shipped by dev-mode OpenBao, this repo's demo stack, and
 * countless tutorials. Compared locally only; the token is never sent anywhere
 * new. A session signed in with one of these is effectively unauthenticated.
 */
const KNOWN_DEFAULT_TOKENS = new Set(['dev-root-token', 'root', 'myroot'])

export function isKnownDefaultToken(token: string | undefined): boolean {
  return token !== undefined && KNOWN_DEFAULT_TOKENS.has(token.trim())
}

export function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '[::1]' ||
    hostname === '::1' ||
    /^127(\.\d{1,3}){3}$/.test(hostname)
  )
}

export interface SessionRiskInput {
  token: string | undefined
  tokenInfo: Pick<TokenSelf, 'policies'> | undefined
  location: Pick<Location, 'protocol' | 'hostname'>
}

/** Pure assessment of what is risky about the current session, most severe first. */
export function assessSessionRisks({
  token,
  tokenInfo,
  location,
}: SessionRiskInput): SessionRisk[] {
  const risks: SessionRisk[] = []

  if (isKnownDefaultToken(token)) {
    risks.push({
      id: 'default-token',
      severity: 'critical',
      title: 'Signed in with a well-known default token',
      detail:
        'Anyone who can reach this OpenBao can do the same. Run a real (non-dev) server, revoke this token, and sign in with a scoped one.',
    })
  }

  if (tokenInfo?.policies.includes('root')) {
    risks.push({
      id: 'root-token',
      severity: 'critical',
      title: 'Signed in with a root token',
      detail:
        'Root tokens bypass every policy and never expire. Use them only to bootstrap, then revoke them and sign in with a scoped identity.',
    })
  }

  if (location.protocol === 'http:' && !isLoopbackHost(location.hostname)) {
    risks.push({
      id: 'insecure-transport',
      severity: 'warning',
      title: 'This connection is not encrypted',
      detail:
        'Tokens and secrets are crossing the network in plain text. Serve Lockplate over HTTPS (terminate TLS at your ingress or load balancer).',
    })
  }

  return risks
}
