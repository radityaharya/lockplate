import { useEffect, useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { z } from 'zod'
import { BrandMark } from '@/components/layout/app-shell'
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
    <div className="flex min-h-svh items-center justify-center bg-canvas px-4 pt-10 pb-24 text-fg">
      <div className="flex w-full max-w-90 flex-col">
        <div className="flex items-center gap-2.5">
          <BrandMark className="size-6" />
          <span className="text-base font-semibold tracking-tight text-fg">OpenBao</span>
        </div>

        {errorMessage ? (
          <>
            <h1 className="mt-10 text-xl font-medium text-fg">Sign-in failed</h1>
            <p className="mt-2 text-sm text-danger">{errorMessage}</p>
            <div className="mt-6">
              <Link to="/login" search={{}} className={buttonVariants()}>
                Back to sign in
              </Link>
            </div>
          </>
        ) : (
          <h1 className="mt-10 flex items-center gap-2.5 text-base font-medium text-fg">
            <Loader2 className="size-4 animate-spin text-fg-muted" aria-hidden />
            Completing sign-in…
          </h1>
        )}
      </div>
    </div>
  )
}
