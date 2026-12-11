import { useEffect, useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { Loader2, ShieldAlert } from 'lucide-react'
import { z } from 'zod'
import { buttonVariants } from '@/components/ui/button'
import { clearOidcPending, peekOidcPending, setAuthSession } from '@/features/auth/auth-store'
import { OpenBaoClient, OpenBaoError } from '@/lib/openbao/client'
import type { BaoAuth } from '@/lib/openbao/schemas'
import { sanitizeRedirectPath } from '@/lib/utils'

const oidcCallbackSearchSchema = z.object({
  code: z.string().optional().catch(undefined),
  state: z.string().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  error_description: z.string().optional().catch(undefined),
})

// Deduplicate OIDC code exchange across React <StrictMode> double-mount
const inflightOidcExchanges = new Map<string, Promise<BaoAuth>>()

export const Route = createFileRoute('/auth/callback')({
  validateSearch: oidcCallbackSearchSchema,
  component: OidcCallbackPage,
})

function OidcCallbackPage() {
  const router = useRouter()
  const search = Route.useSearch()
  const [exchangeError, setExchangeError] = useState<string | null>(null)

  const paramError = search.error
    ? search.error_description || `Identity provider error: ${search.error}`
    : !search.code || !search.state
      ? 'Missing authorization code or state from identity provider callback.'
      : null

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, document.title, '/auth/callback')
    }

    if (paramError || !search.code || !search.state) {
      return
    }

    const pending = peekOidcPending()
    if (!pending?.clientNonce) {
      queueMicrotask(() => {
        setExchangeError('Missing OIDC client nonce in browser session. Please sign in again.')
      })
      return
    }

    const exchangeKey = `${search.state}:${search.code}`
    let promise = inflightOidcExchanges.get(exchangeKey)
    if (!promise) {
      const client = new OpenBaoClient({ namespace: pending.namespace })
      promise = client.exchangeOidcCallback({
        mount: pending.mount || 'oidc',
        code: search.code,
        state: search.state,
        clientNonce: pending.clientNonce,
      })
      inflightOidcExchanges.set(exchangeKey, promise)
    }

    let cancelled = false
    void promise
      .then((auth) => {
        clearOidcPending()
        inflightOidcExchanges.delete(exchangeKey)
        if (cancelled) return
        setAuthSession({
          token: auth.client_token,
          namespace: pending.namespace,
        })
        const safeDest = sanitizeRedirectPath(pending.redirectAfter, '/')
        void router.navigate({ href: safeDest, replace: true })
      })
      .catch((err) => {
        clearOidcPending()
        inflightOidcExchanges.delete(exchangeKey)
        if (cancelled) return
        if (err instanceof OpenBaoError) {
          setExchangeError(err.errors[0] || `OIDC token exchange failed (${err.status})`)
        } else {
          setExchangeError(err instanceof Error ? err.message : 'OIDC token exchange failed')
        }
      })

    return () => {
      cancelled = true
    }
  }, [paramError, router, search.code, search.state])

  const errorMessage = paramError ?? exchangeError

  return (
    <div className="bg-vault-grid flex min-h-screen items-center justify-center p-6 text-fg">
      <div className="w-full max-w-md rounded-2xl border border-hairline-strong bg-surface p-6 text-center shadow-2xl">
        {errorMessage ? (
          <>
            <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl border border-danger/35 bg-danger/10 text-danger">
              <ShieldAlert className="size-5" />
            </div>
            <h1 className="text-base font-semibold">SSO Sign-In Failed</h1>
            <p className="mt-2 rounded-lg border border-hairline bg-canvas/70 p-3 text-xs text-fg-muted">
              {errorMessage}
            </p>
            <div className="mt-5 flex justify-center">
              <Link to="/login" search={{}} className={buttonVariants()}>
                Back to Sign In
              </Link>
            </div>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto mb-3 size-8 animate-spin text-accent" />
            <h1 className="text-base font-semibold">Completing OIDC Handshake…</h1>
            <p className="mt-1 text-xs text-fg-muted">
              Exchanging authorization code with OpenBao for a scoped session token.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
