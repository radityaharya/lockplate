import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Shield,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  generateClientNonce,
  getAuthSession,
  saveOidcPending,
  setAuthSession,
} from '@/features/auth/auth-store'
import { OpenBaoClient, OpenBaoError } from '@/lib/openbao/client'
import { baoQueries } from '@/lib/openbao/queries'
import { formatFormError, sanitizeRedirectPath } from '@/lib/utils'

const loginSearchSchema = z.object({
  redirect: z.string().optional().catch(undefined),
})

const tokenLoginSchema = z.object({
  token: z.string().min(1, 'OpenBao token is required'),
  namespace: z.string(),
})

const oidcLoginSchema = z.object({
  mount: z.string().min(1, 'OIDC mount path is required'),
  role: z.string(),
  namespace: z.string(),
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
  const router = useRouter()
  const { redirect: redirectTo } = Route.useSearch()
  const [showToken, setShowToken] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  const anonClient = new OpenBaoClient()
  const healthQuery = useQuery(baoQueries.health(anonClient))

  const tokenForm = useForm({
    defaultValues: {
      token: '',
      namespace: '',
    },
    validators: {
      onSubmit: tokenLoginSchema,
    },
    onSubmit: async ({ value }) => {
      setAuthError(null)
      const client = new OpenBaoClient({
        token: value.token.trim(),
        namespace: value.namespace.trim() || undefined,
      })
      try {
        const self = await client.lookupSelf()
        setAuthSession({
          token: value.token.trim(),
          namespace: value.namespace.trim() || undefined,
        })
        toast.success(`Signed in as ${self.display_name || 'token'}`)
        const safeDest = sanitizeRedirectPath(redirectTo, '/')
        void router.navigate({ href: safeDest, replace: true })
      } catch (err) {
        const message =
          err instanceof OpenBaoError
            ? err.errors[0] || `Authentication failed (${err.status})`
            : err instanceof Error
              ? err.message
              : 'Unable to verify token against OpenBao'
        setAuthError(message)
      }
    },
  })

  const oidcForm = useForm({
    defaultValues: {
      mount: 'oidc',
      role: '',
      namespace: '',
    },
    validators: {
      onSubmit: oidcLoginSchema,
    },
    onSubmit: async ({ value }) => {
      setAuthError(null)
      const client = new OpenBaoClient({
        namespace: value.namespace.trim() || undefined,
      })
      try {
        const clientNonce = generateClientNonce()
        const redirectUri = `${window.location.origin}/auth/callback`
        const authUrl = await client.getOidcAuthUrl({
          mount: value.mount.trim(),
          role: value.role.trim() || undefined,
          redirectUri,
          clientNonce,
        })
        saveOidcPending({
          mount: value.mount.trim(),
          clientNonce,
          namespace: value.namespace.trim() || undefined,
          redirectAfter: sanitizeRedirectPath(redirectTo, '/'),
        })
        window.location.assign(authUrl)
      } catch (err) {
        const message =
          err instanceof OpenBaoError
            ? err.errors[0] || `OIDC mount "${value.mount}" error (${err.status})`
            : err instanceof Error
              ? err.message
              : 'Failed to initialize OIDC login'
        setAuthError(message)
      }
    },
  })

  const health = healthQuery.data
  const clusterReady = Boolean(health && health.initialized && !health.sealed)

  return (
    <div className="bg-vault-grid relative flex min-h-screen flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md space-y-6">
        {/* Header / Brand */}
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-2xl border border-accent/40 bg-accent-soft text-accent shadow-lg shadow-accent/10">
            <Shield className="size-6" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-fg">OpenBao Studio</h1>
          <p className="mt-1 text-xs text-fg-muted">
            Zero-fork secrets matrix & cryptographic control plane
          </p>

          {/* Live Cluster Health Pill */}
          <div className="mt-3 flex items-center gap-2">
            {healthQuery.isLoading ? (
              <Badge variant="secondary">Checking OpenBao cluster…</Badge>
            ) : healthQuery.isError ? (
              <Badge variant="danger">OpenBao unreachable at /v1</Badge>
            ) : (
              <Badge variant={clusterReady ? 'success' : 'warning'}>
                <span
                  className={`size-1.5 rounded-full ${clusterReady ? 'bg-success' : 'bg-warning'}`}
                />
                {clusterReady
                  ? 'Initialized & Unsealed'
                  : health?.sealed
                    ? 'Sealed'
                    : 'Uninitialized'}
                {health?.version ? ` · v${health.version}` : ''}
              </Badge>
            )}
          </div>
        </div>

        {/* Auth Card */}
        <Card className="border-hairline-strong bg-surface/95 shadow-2xl backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="size-4 text-accent" />
              Authenticate Session
            </CardTitle>
            <CardDescription>
              Tokens stay in memory + sessionStorage and are cleared on sign out.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {authError ? (
              <div className="rounded-xl border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
                {authError}
              </div>
            ) : null}

            <Tabs defaultValue="token">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="token">
                  <KeyRound className="size-3.5" />
                  Token
                </TabsTrigger>
                <TabsTrigger value="oidc">
                  <Fingerprint className="size-3.5" />
                  OIDC / SSO
                </TabsTrigger>
              </TabsList>

              <TabsContent value="token">
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    void tokenForm.handleSubmit()
                  }}
                  className="space-y-4 pt-1"
                >
                  <tokenForm.Field
                    name="token"
                    validators={{ onChange: tokenLoginSchema.shape.token }}
                  >
                    {(field) => {
                      const err = field.state.meta.errors[0]
                      return (
                        <div className="space-y-1.5">
                          <Label htmlFor="bao-token">OpenBao Token</Label>
                          <div className="relative">
                            <Input
                              id="bao-token"
                              type={showToken ? 'text' : 'password'}
                              value={field.state.value}
                              onBlur={field.handleBlur}
                              onChange={(e) => field.handleChange(e.target.value)}
                              placeholder="hvs.CAESIQ... or dev-root-token"
                              className="pr-9 font-mono text-xs"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => setShowToken((v) => !v)}
                              className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-fg-muted hover:text-fg"
                              aria-label={showToken ? 'Hide token' : 'Show token'}
                            >
                              {showToken ? (
                                <EyeOff className="size-3.5" />
                              ) : (
                                <Eye className="size-3.5" />
                              )}
                            </button>
                          </div>
                          {field.state.meta.isTouched && err ? (
                            <p className="text-[11px] text-danger">{formatFormError(err)}</p>
                          ) : null}
                        </div>
                      )
                    }}
                  </tokenForm.Field>

                  <tokenForm.Field name="namespace">
                    {(field) => (
                      <div className="space-y-1.5">
                        <Label htmlFor="token-ns">
                          Namespace <span className="text-fg-subtle">(optional)</span>
                        </Label>
                        <Input
                          id="token-ns"
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          placeholder="admin/engineering"
                          className="font-mono text-xs"
                        />
                      </div>
                    )}
                  </tokenForm.Field>

                  <tokenForm.Subscribe selector={(s) => [s.isSubmitting]}>
                    {([isSubmitting]) => (
                      <Button type="submit" className="w-full" disabled={isSubmitting}>
                        {isSubmitting ? 'Verifying Token…' : 'Sign In with Token'}
                        <ArrowRight className="size-4" />
                      </Button>
                    )}
                  </tokenForm.Subscribe>

                  {import.meta.env.DEV ? (
                    <div className="flex items-center justify-between rounded-lg border border-hairline bg-canvas/60 px-3 py-2 text-[11px] text-fg-muted">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="size-3.5 text-accent" />
                        Local dev token: <code className="font-mono text-fg">dev-root-token</code>
                      </span>
                      <button
                        type="button"
                        className="cursor-pointer font-medium text-accent hover:underline"
                        onClick={() => tokenForm.setFieldValue('token', 'dev-root-token')}
                      >
                        Fill
                      </button>
                    </div>
                  ) : null}
                </form>
              </TabsContent>

              <TabsContent value="oidc">
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    void oidcForm.handleSubmit()
                  }}
                  className="space-y-4 pt-1"
                >
                  <oidcForm.Field
                    name="mount"
                    validators={{ onChange: oidcLoginSchema.shape.mount }}
                  >
                    {(field) => {
                      const err = field.state.meta.errors[0]
                      return (
                        <div className="space-y-1.5">
                          <Label htmlFor="oidc-mount">OIDC Auth Mount</Label>
                          <Input
                            id="oidc-mount"
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChange={(e) => field.handleChange(e.target.value)}
                            placeholder="oidc"
                            className="font-mono text-xs"
                          />
                          {field.state.meta.isTouched && err ? (
                            <p className="text-[11px] text-danger">{formatFormError(err)}</p>
                          ) : null}
                        </div>
                      )
                    }}
                  </oidcForm.Field>

                  <oidcForm.Field name="role">
                    {(field) => (
                      <div className="space-y-1.5">
                        <Label htmlFor="oidc-role">
                          Role <span className="text-fg-subtle">(default if blank)</span>
                        </Label>
                        <Input
                          id="oidc-role"
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          placeholder="developer"
                          className="font-mono text-xs"
                        />
                      </div>
                    )}
                  </oidcForm.Field>

                  <oidcForm.Field name="namespace">
                    {(field) => (
                      <div className="space-y-1.5">
                        <Label htmlFor="oidc-ns">
                          Namespace <span className="text-fg-subtle">(optional)</span>
                        </Label>
                        <Input
                          id="oidc-ns"
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          placeholder="admin"
                          className="font-mono text-xs"
                        />
                      </div>
                    )}
                  </oidcForm.Field>

                  <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2 text-[11px] text-fg-muted">
                    <div className="flex items-center gap-1.5 font-medium text-fg">
                      <CheckCircle2 className="size-3.5 text-accent" />
                      Configured Callback URI
                    </div>
                    <code className="mt-1 block truncate font-mono text-[10px] text-fg-subtle">
                      {typeof window !== 'undefined'
                        ? `${window.location.origin}/auth/callback`
                        : '/auth/callback'}
                    </code>
                  </div>

                  <oidcForm.Subscribe selector={(s) => [s.isSubmitting]}>
                    {([isSubmitting]) => (
                      <Button type="submit" className="w-full" disabled={isSubmitting}>
                        {isSubmitting ? 'Redirecting to IdP…' : 'Continue with SSO'}
                        <ArrowRight className="size-4" />
                      </Button>
                    )}
                  </oidcForm.Subscribe>
                </form>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        <div className="flex items-center justify-center gap-4 text-[11px] text-fg-subtle">
          <a href="/legacy-ui/" className="hover:text-fg-muted">
            Native OpenBao UI →
          </a>
        </div>
      </div>
    </div>
  )
}
