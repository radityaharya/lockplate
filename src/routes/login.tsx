import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { z } from 'zod'
import { BrandMark } from '@/components/layout/app-shell'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getAuthSession } from '@/features/auth/auth-store'
import {
  AppRoleLoginForm,
  LdapLoginForm,
  UserpassLoginForm,
} from '@/features/auth/login-forms/credentials-forms'
import { OidcLoginForm, TokenLoginForm } from '@/features/auth/login-forms/token-oidc-forms'
import { OpenBaoClient } from '@/lib/openbao/client'
import { baoQueries } from '@/lib/openbao/queries'
import { useRuntimeConfig } from '@/lib/runtime-config'
import { cn } from '@/lib/utils'

const loginSearchSchema = z.object({
  redirect: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  beforeLoad: () => {
    const session = getAuthSession()
    if (session?.token) {
      throw redirect({ to: '/' })
    }
  },
  component: LoginPage,
})

function LoginPage() {
  const { redirect: redirectTo } = Route.useSearch()
  const [showToken, setShowToken] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  const anonClient = useMemo(() => new OpenBaoClient(), [])
  const healthQuery = useQuery(baoQueries.health(anonClient))
  const { legacyUi } = useRuntimeConfig()

  const health = healthQuery.data
  const serverLabel = healthQuery.isPending
    ? 'Checking server…'
    : healthQuery.isError
      ? 'Server unreachable'
      : !health?.initialized
        ? 'Not initialized'
        : health.sealed
          ? 'Sealed'
          : 'Unsealed'
  const serverDot = health && health.initialized && !health.sealed ? 'bg-success' : 'bg-warning'
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  return (
    <div className="flex min-h-svh items-center justify-center bg-canvas px-4 pt-10 pb-12 text-fg">
      <div className="flex w-full max-w-90 flex-col">
        <div className="flex items-center gap-2.5">
          <BrandMark className="size-6" />
          <span className="text-base font-semibold tracking-tight text-fg">Lockplate</span>
        </div>

        <h1 className="mt-10 text-xl font-medium text-fg">Sign in</h1>

        <div className="mt-2 flex items-center gap-2 text-xs text-fg-muted">
          <span
            aria-hidden
            className={cn(
              'size-1.5 shrink-0 rounded-full',
              healthQuery.isPending ? 'bg-fg-subtle' : serverDot,
            )}
          />
          <span className="truncate font-mono">{origin}</span>
          <span className="shrink-0 text-fg-subtle">·</span>
          <span className="shrink-0">{serverLabel}</span>
        </div>

        <Tabs
          defaultValue="token"
          onValueChange={() => setAuthError(null)}
          className="mt-6 flex flex-col"
        >
          <TabsList className="grid w-full grid-cols-5">
            <TabsTrigger value="oidc" className="px-1.5 text-xs">
              SSO
            </TabsTrigger>
            <TabsTrigger value="token" className="px-1.5 text-xs">
              Token
            </TabsTrigger>
            <TabsTrigger value="userpass" className="px-1.5 text-xs">
              User
            </TabsTrigger>
            <TabsTrigger value="ldap" className="px-1.5 text-xs">
              LDAP
            </TabsTrigger>
            <TabsTrigger value="approle" className="px-1.5 text-xs">
              AppRole
            </TabsTrigger>
          </TabsList>

          <TabsContent value="token" className="mt-4" keepMounted>
            <TokenLoginForm
              redirectTo={redirectTo}
              onError={setAuthError}
              showToken={showToken}
              onToggleToken={() => setShowToken((v) => !v)}
            />
          </TabsContent>

          <TabsContent value="userpass" className="mt-4" keepMounted>
            <UserpassLoginForm
              redirectTo={redirectTo}
              onError={setAuthError}
              showPassword={showPassword}
              onTogglePassword={() => setShowPassword((v) => !v)}
            />
          </TabsContent>

          <TabsContent value="oidc" className="mt-4" keepMounted>
            <OidcLoginForm redirectTo={redirectTo} onError={setAuthError} origin={origin} />
          </TabsContent>

          <TabsContent value="ldap" className="mt-4" keepMounted>
            <LdapLoginForm
              redirectTo={redirectTo}
              onError={setAuthError}
              showPassword={showPassword}
              onTogglePassword={() => setShowPassword((v) => !v)}
            />
          </TabsContent>

          <TabsContent value="approle" className="mt-4" keepMounted>
            <AppRoleLoginForm redirectTo={redirectTo} onError={setAuthError} />
          </TabsContent>
        </Tabs>

        {authError ? (
          <p role="alert" className="mt-4 text-sm text-danger">
            {authError}
          </p>
        ) : null}

        <footer className="mt-10 space-y-2 text-xs text-fg-subtle">
          <div className="flex flex-wrap items-center gap-2">
            <span>{health?.version ? `OpenBao v${health.version}` : 'OpenBao'}</span>
            <span aria-hidden>·</span>
            <Link to="/unwrap" className="hover:text-fg-muted">
              Unwrap share link
            </Link>
            {legacyUi ? (
              <>
                <span aria-hidden>·</span>
                <a
                  href="/legacy-ui/"
                  className="inline-flex items-center gap-1 outline-none hover:text-fg-muted focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  Open legacy UI
                  <ExternalLink className="size-3.5" />
                </a>
              </>
            ) : null}
          </div>
          <p className="text-[11px] text-fg-subtle/80">
            Independent UI for OpenBao. Not affiliated with or endorsed by the OpenBao project.
          </p>
        </footer>
      </div>
    </div>
  )
}
