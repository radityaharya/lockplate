import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { OpenBaoClient } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'

const SESSION_KEY = 'openbao_studio_session_v1'
const OIDC_STATE_KEY = 'openbao_studio_oidc_pending_v1'

export interface AuthSession {
  token: string
  namespace?: string
}

export interface OidcPendingState {
  mount: string
  clientNonce: string
  namespace?: string
  redirectAfter?: string
}

let memorySession: AuthSession | null = loadInitialSession()
const listeners = new Set<() => void>()
let lastAutoRenewedCycleKey: string | null = null

function loadInitialSession(): AuthSession | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<AuthSession>
    if (typeof parsed.token === 'string' && parsed.token.trim().length > 0) {
      return {
        token: parsed.token,
        namespace: typeof parsed.namespace === 'string' ? parsed.namespace : undefined,
      }
    }
  } catch {
    // ignore corrupt storage
  }
  return null
}

function notify() {
  for (const listener of listeners) {
    listener()
  }
}

export function getAuthSession(): AuthSession | null {
  return memorySession
}

export function setAuthSession(session: AuthSession): void {
  lastAutoRenewedCycleKey = null
  memorySession = {
    token: session.token.trim(),
    namespace: session.namespace?.trim() || undefined,
  }
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(memorySession))
  }
  notify()
}

export function setAuthNamespace(namespace: string | undefined, queryClient?: QueryClient): void {
  if (!memorySession) return
  const cleanNs = namespace?.trim().replace(/^\/+|\/+$/g, '') || undefined
  if (memorySession.namespace === cleanNs) return
  memorySession = {
    ...memorySession,
    namespace: cleanNs,
  }
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(memorySession))
  }
  queryClient?.clear()
  notify()
}

export function clearAuthSession(queryClient?: QueryClient): void {
  memorySession = null
  lastAutoRenewedCycleKey = null
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(SESSION_KEY)
    window.sessionStorage.removeItem(OIDC_STATE_KEY)
  }
  queryClient?.clear()
  notify()
}

export function saveOidcPending(state: OidcPendingState): void {
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(OIDC_STATE_KEY, JSON.stringify(state))
  }
}

export function peekOidcPending(): OidcPendingState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(OIDC_STATE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as OidcPendingState
  } catch {
    return null
  }
}

export function clearOidcPending(): void {
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(OIDC_STATE_KEY)
  }
}

export function consumeOidcPending(): OidcPendingState | null {
  const pending = peekOidcPending()
  clearOidcPending()
  return pending
}

export function generateClientNonce(): string {
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAuthSession(): AuthSession | null {
  return useSyncExternalStore(subscribe, getAuthSession, () => null)
}

/**
 * Non-hook client for route loaders (`loader: ({ context }) => ...`).
 * Same configuration as `useOpenBaoClient`, so query keys and data are shared.
 */
export function getOpenBaoClient(queryClient: QueryClient): OpenBaoClient {
  const session = getAuthSession()
  return new OpenBaoClient({
    token: session?.token,
    namespace: session?.namespace,
    onUnauthorized: () => {
      if (getAuthSession()) {
        clearAuthSession(queryClient)
      }
    },
  })
}

export function useOpenBaoClient(): OpenBaoClient {
  const session = useAuthSession()
  const queryClient = useQueryClient()

  return useMemo(() => {
    return new OpenBaoClient({
      token: session?.token,
      namespace: session?.namespace,
      onUnauthorized: () => {
        if (getAuthSession()) {
          clearAuthSession(queryClient)
        }
      },
    })
  }, [session?.token, session?.namespace, queryClient])
}

export function useTokenLease(options: { tick?: boolean; autoRenew?: boolean } = {}) {
  const { tick = false, autoRenew = false } = options
  const session = useAuthSession()
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [isRenewing, setIsRenewing] = useState(false)

  const selfQuery = useQuery({
    ...baoQueries.self(client),
    enabled: Boolean(session?.token),
    refetchInterval: 60_000,
  })

  const hasExpiringTtl = Boolean(
    selfQuery.data && (selfQuery.data.ttl > 0 || selfQuery.data.expire_time),
  )

  useEffect(() => {
    if (!hasExpiringTtl || (!tick && !autoRenew)) return
    const id = window.setInterval(
      () => {
        setNowMs(Date.now())
      },
      tick ? 1000 : 15_000,
    )
    return () => window.clearInterval(id)
  }, [hasExpiringTtl, tick, autoRenew])

  const remainingSeconds = useMemo(() => {
    if (!selfQuery.data || !hasExpiringTtl) return null
    const elapsedSec = Math.max(0, Math.floor((nowMs - selfQuery.dataUpdatedAt) / 1000))
    return Math.max(0, selfQuery.data.ttl - elapsedSec)
  }, [hasExpiringTtl, nowMs, selfQuery.data, selfQuery.dataUpdatedAt])

  const renewNow = useCallback(async () => {
    if (isRenewing) return
    setIsRenewing(true)
    try {
      await client.renewSelf()
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.self() })
      toast.success('Token lease renewed')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to renew token')
    } finally {
      setIsRenewing(false)
    }
  }, [client, isRenewing, queryClient])

  useEffect(() => {
    if (!autoRenew) return
    const info = selfQuery.data
    if (!info || !info.renewable || remainingSeconds === null) return
    const threshold = Math.max(60, Math.floor((info.creation_ttl || 3600) * 0.15))
    const cycleKey = `${info.accessor}:${selfQuery.dataUpdatedAt}`
    if (
      remainingSeconds > 0 &&
      remainingSeconds <= threshold &&
      lastAutoRenewedCycleKey !== cycleKey
    ) {
      lastAutoRenewedCycleKey = cycleKey
      void client
        .renewSelf()
        .then(() => queryClient.invalidateQueries({ queryKey: baoQueryKeys.self() }))
        .catch(() => {
          // user can manually renew or re-login
        })
    }
  }, [autoRenew, remainingSeconds, selfQuery.data, selfQuery.dataUpdatedAt, client, queryClient])

  return {
    tokenInfo: selfQuery.data,
    isLoading: selfQuery.isLoading,
    remainingSeconds,
    isRenewing,
    renewNow,
  }
}
