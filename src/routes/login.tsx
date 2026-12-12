import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useRouter } from '@tanstack/react-router'
import { Eye, EyeOff, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { BrandMark } from '@/components/layout/app-shell'
import { Button } from '@/components/ui/button'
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
import { cn, formatFormError, sanitizeRedirectPath } from '@/lib/utils'

const loginSearchSchema = z.object({
  redirect: z.string().optional().catch(undefined),
})

const tokenLoginSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  namespace: z.string(),
})

const userpassLoginSchema = z.object({
  mount: z.string().min(1, 'Auth mount is required'),
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  namespace: z.string(),
})

const oidcLoginSchema = z.object({
  mount: z.string().min(1, 'OIDC mount is required'),
  role: z.string(),
  namespace: z.string(),
})

const ldapLoginSchema = z.object({
  mount: z.string().min(1, 'LDAP mount is required'),
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  namespace: z.string(),
})

const approleLoginSchema = z.object({
  mount: z.string().min(1, 'AppRole mount is required'),
  roleId: z.string().trim().min(1, 'Role ID is required'),
  secretId: z.string(),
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
  const [showPassword, setShowPassword] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  const anonClient = useMemo(() => new OpenBaoClient(), [])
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
        setAuthError(errorMessage(err, 'Unable to verify token against OpenBao'))
      }
    },
  })

  const userpassForm = useForm({
    defaultValues: {
      mount: 'userpass',
      username: '',
      password: '',
      namespace: '',
    },
    validators: {
      onSubmit: userpassLoginSchema,
    },
    onSubmit: async ({ value }) => {
      setAuthError(null)
      const namespace = value.namespace.trim() || undefined
      const username = value.username.trim()
      const client = new OpenBaoClient({ namespace })
      try {
        const auth = await client.loginUserpass({
          mount: value.mount.trim() || 'userpass',
          username,
          password: value.password,
        })
        setAuthSession({
          token: auth.client_token,
          namespace,
        })
        toast.success(`Signed in as ${username}`)
        const safeDest = sanitizeRedirectPath(redirectTo, '/')
        void router.navigate({ href: safeDest, replace: true })
      } catch (err) {
        setAuthError(errorMessage(err, 'Unable to authenticate with OpenBao'))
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
        setAuthError(errorMessage(err, 'Failed to initialize OIDC sign-in'))
      }
    },
  })

  const ldapForm = useForm({
    defaultValues: {
      mount: 'ldap',
      username: '',
      password: '',
      namespace: '',
    },
    validators: {
      onSubmit: ldapLoginSchema,
    },
    onSubmit: async ({ value }) => {
      setAuthError(null)
      const namespace = value.namespace.trim() || undefined
      const username = value.username.trim()
      const client = new OpenBaoClient({ namespace })
      try {
        const auth = await client.loginLdap({
          mount: value.mount.trim() || 'ldap',
          username,
          password: value.password,
        })
        setAuthSession({ token: auth.client_token, namespace })
        toast.success(`Signed in as ${username}`)
        const safeDest = sanitizeRedirectPath(redirectTo, '/')
        void router.navigate({ href: safeDest, replace: true })
      } catch (err) {
        setAuthError(errorMessage(err, 'Unable to authenticate with LDAP'))
      }
    },
  })

  const approleForm = useForm({
    defaultValues: {
      mount: 'approle',
      roleId: '',
      secretId: '',
      namespace: '',
    },
    validators: {
      onSubmit: approleLoginSchema,
    },
    onSubmit: async ({ value }) => {
      setAuthError(null)
      const namespace = value.namespace.trim() || undefined
      const client = new OpenBaoClient({ namespace })
      try {
        const auth = await client.loginAppRole({
          mount: value.mount.trim() || 'approle',
          roleId: value.roleId.trim(),
          secretId: value.secretId.trim() || undefined,
        })
        setAuthSession({ token: auth.client_token, namespace })
        toast.success('Signed in via AppRole')
        const safeDest = sanitizeRedirectPath(redirectTo, '/')
        void router.navigate({ href: safeDest, replace: true })
      } catch (err) {
        setAuthError(errorMessage(err, 'Unable to authenticate with AppRole'))
      }
    },
  })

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
          <span className="text-base font-semibold tracking-tight text-fg">OpenBao</span>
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

          <TabsContent value="token" className="mt-4">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void tokenForm.handleSubmit()
              }}
              className="flex flex-col gap-4"
            >
              <tokenForm.Field name="token" validators={{ onChange: tokenLoginSchema.shape.token }}>
                {(field) => {
                  const err = field.state.meta.errors[0]
                  return (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="bao-token">Token</Label>
                      <div className="relative">
                        <Input
                          id="bao-token"
                          type={showToken ? 'text' : 'password'}
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          placeholder="hvs.…"
                          className="pr-9 font-mono"
                          autoFocus
                          autoComplete="off"
                          aria-invalid={
                            field.state.meta.isTouched && Boolean(err) ? true : undefined
                          }
                        />
                        <button
                          type="button"
                          onClick={() => setShowToken((v) => !v)}
                          className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-fg-muted outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                          aria-label={showToken ? 'Hide token' : 'Show token'}
                        >
                          {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                      {field.state.meta.isTouched && err ? (
                        <p className="text-xs text-danger">{formatFormError(err)}</p>
                      ) : null}
                    </div>
                  )
                }}
              </tokenForm.Field>

              <tokenForm.Field name="namespace">
                {(field) => (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="token-ns">
                      Namespace <span className="text-fg-subtle">(optional)</span>
                    </Label>
                    <Input
                      id="token-ns"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="admin/engineering"
                      className="font-mono"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                )}
              </tokenForm.Field>

              <tokenForm.Subscribe selector={(s) => [s.isSubmitting]}>
                {([isSubmitting]) => (
                  <Button type="submit" className="w-full" disabled={isSubmitting}>
                    {isSubmitting ? 'Signing in…' : 'Sign in'}
                  </Button>
                )}
              </tokenForm.Subscribe>

              {import.meta.env.DEV ? (
                <p className="flex items-center justify-between gap-3 text-xs text-fg-subtle">
                  <span>
                    Local dev? Use token{' '}
                    <code className="font-mono text-fg-muted">dev-root-token</code>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-mr-2.5 shrink-0"
                    onClick={() => tokenForm.setFieldValue('token', 'dev-root-token')}
                  >
                    Fill token
                  </Button>
                </p>
              ) : null}
            </form>
          </TabsContent>

          <TabsContent value="userpass" className="mt-4">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void userpassForm.handleSubmit()
              }}
              className="flex flex-col gap-4"
            >
              <userpassForm.Field
                name="username"
                validators={{ onChange: userpassLoginSchema.shape.username }}
              >
                {(field) => {
                  const err = field.state.meta.errors[0]
                  return (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="userpass-username">Username</Label>
                      <Input
                        id="userpass-username"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="admin"
                        autoComplete="username"
                        className="font-mono"
                        aria-invalid={field.state.meta.isTouched && Boolean(err) ? true : undefined}
                      />
                      {field.state.meta.isTouched && err ? (
                        <p className="text-xs text-danger">{formatFormError(err)}</p>
                      ) : null}
                    </div>
                  )
                }}
              </userpassForm.Field>

              <userpassForm.Field
                name="password"
                validators={{ onChange: userpassLoginSchema.shape.password }}
              >
                {(field) => {
                  const err = field.state.meta.errors[0]
                  return (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="userpass-password">Password</Label>
                      <div className="relative">
                        <Input
                          id="userpass-password"
                          type={showPassword ? 'text' : 'password'}
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          autoComplete="current-password"
                          className="pr-9 font-mono"
                          aria-invalid={
                            field.state.meta.isTouched && Boolean(err) ? true : undefined
                          }
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-fg-muted outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? (
                            <EyeOff className="size-4" />
                          ) : (
                            <Eye className="size-4" />
                          )}
                        </button>
                      </div>
                      {field.state.meta.isTouched && err ? (
                        <p className="text-xs text-danger">{formatFormError(err)}</p>
                      ) : null}
                    </div>
                  )
                }}
              </userpassForm.Field>

              <div className="grid grid-cols-2 gap-3">
                <userpassForm.Field
                  name="mount"
                  validators={{ onChange: userpassLoginSchema.shape.mount }}
                >
                  {(field) => {
                    const err = field.state.meta.errors[0]
                    return (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="userpass-mount">Auth mount</Label>
                        <Input
                          id="userpass-mount"
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          placeholder="userpass"
                          className="font-mono"
                          aria-invalid={
                            field.state.meta.isTouched && Boolean(err) ? true : undefined
                          }
                        />
                        {field.state.meta.isTouched && err ? (
                          <p className="text-xs text-danger">{formatFormError(err)}</p>
                        ) : null}
                      </div>
                    )
                  }}
                </userpassForm.Field>

                <userpassForm.Field name="namespace">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="userpass-ns">
                        Namespace <span className="text-fg-subtle">(optional)</span>
                      </Label>
                      <Input
                        id="userpass-ns"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="admin"
                        className="font-mono"
                      />
                    </div>
                  )}
                </userpassForm.Field>
              </div>

              <userpassForm.Subscribe selector={(s) => [s.isSubmitting]}>
                {([isSubmitting]) => (
                  <Button type="submit" className="w-full" disabled={isSubmitting}>
                    {isSubmitting ? 'Signing in…' : 'Sign in'}
                  </Button>
                )}
              </userpassForm.Subscribe>
            </form>
          </TabsContent>

          <TabsContent value="oidc" className="mt-4">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void oidcForm.handleSubmit()
              }}
              className="flex flex-col gap-4"
            >
              <oidcForm.Field name="mount" validators={{ onChange: oidcLoginSchema.shape.mount }}>
                {(field) => {
                  const err = field.state.meta.errors[0]
                  return (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="oidc-mount">OIDC mount</Label>
                      <Input
                        id="oidc-mount"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="oidc"
                        className="font-mono"
                        aria-invalid={field.state.meta.isTouched && Boolean(err) ? true : undefined}
                      />
                      {field.state.meta.isTouched && err ? (
                        <p className="text-xs text-danger">{formatFormError(err)}</p>
                      ) : null}
                    </div>
                  )
                }}
              </oidcForm.Field>

              <div className="grid grid-cols-2 gap-3">
                <oidcForm.Field name="role">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="oidc-role">
                        Role <span className="text-fg-subtle">(optional)</span>
                      </Label>
                      <Input
                        id="oidc-role"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="developer"
                        className="font-mono"
                      />
                    </div>
                  )}
                </oidcForm.Field>

                <oidcForm.Field name="namespace">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="oidc-ns">
                        Namespace <span className="text-fg-subtle">(optional)</span>
                      </Label>
                      <Input
                        id="oidc-ns"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="admin"
                        className="font-mono"
                      />
                    </div>
                  )}
                </oidcForm.Field>
              </div>

              <p className="truncate font-mono text-xs text-fg-subtle">
                Redirect URI: {origin}/auth/callback
              </p>

              <oidcForm.Subscribe selector={(s) => [s.isSubmitting]}>
                {([isSubmitting]) => (
                  <Button type="submit" className="w-full" disabled={isSubmitting}>
                    {isSubmitting ? 'Redirecting…' : 'Continue with SSO'}
                  </Button>
                )}
              </oidcForm.Subscribe>
            </form>
          </TabsContent>

          <TabsContent value="ldap" className="mt-4">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void ldapForm.handleSubmit()
              }}
              className="flex flex-col gap-4"
            >
              <ldapForm.Field
                name="username"
                validators={{ onChange: ldapLoginSchema.shape.username }}
              >
                {(field) => {
                  const err = field.state.meta.errors[0]
                  return (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="ldap-username">LDAP username</Label>
                      <Input
                        id="ldap-username"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="jdoe"
                        className="font-mono"
                        autoComplete="username"
                        aria-invalid={field.state.meta.isTouched && Boolean(err) ? true : undefined}
                      />
                      {field.state.meta.isTouched && err ? (
                        <p className="text-xs text-danger">{formatFormError(err)}</p>
                      ) : null}
                    </div>
                  )
                }}
              </ldapForm.Field>

              <ldapForm.Field
                name="password"
                validators={{ onChange: ldapLoginSchema.shape.password }}
              >
                {(field) => {
                  const err = field.state.meta.errors[0]
                  return (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="ldap-password">Password</Label>
                      <Input
                        id="ldap-password"
                        type={showPassword ? 'text' : 'password'}
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="••••••••"
                        className="font-mono"
                        autoComplete="current-password"
                        aria-invalid={field.state.meta.isTouched && Boolean(err) ? true : undefined}
                      />
                      {field.state.meta.isTouched && err ? (
                        <p className="text-xs text-danger">{formatFormError(err)}</p>
                      ) : null}
                    </div>
                  )
                }}
              </ldapForm.Field>

              <div className="grid grid-cols-2 gap-3">
                <ldapForm.Field name="mount">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="ldap-mount">Mount</Label>
                      <Input
                        id="ldap-mount"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="ldap"
                        className="font-mono"
                      />
                    </div>
                  )}
                </ldapForm.Field>
                <ldapForm.Field name="namespace">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="ldap-ns">
                        Namespace <span className="text-fg-subtle">(optional)</span>
                      </Label>
                      <Input
                        id="ldap-ns"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="admin"
                        className="font-mono"
                      />
                    </div>
                  )}
                </ldapForm.Field>
              </div>

              <ldapForm.Subscribe selector={(s) => [s.isSubmitting]}>
                {([isSubmitting]) => (
                  <Button type="submit" className="w-full" disabled={isSubmitting}>
                    {isSubmitting ? 'Signing in…' : 'Sign in with LDAP'}
                  </Button>
                )}
              </ldapForm.Subscribe>
            </form>
          </TabsContent>

          <TabsContent value="approle" className="mt-4">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void approleForm.handleSubmit()
              }}
              className="flex flex-col gap-4"
            >
              <approleForm.Field
                name="roleId"
                validators={{ onChange: approleLoginSchema.shape.roleId }}
              >
                {(field) => {
                  const err = field.state.meta.errors[0]
                  return (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="approle-role-id">Role ID</Label>
                      <Input
                        id="approle-role-id"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="db02de05-fa39-4855-059b-67221c5c2f63"
                        className="font-mono"
                        autoComplete="off"
                        aria-invalid={field.state.meta.isTouched && Boolean(err) ? true : undefined}
                      />
                      {field.state.meta.isTouched && err ? (
                        <p className="text-xs text-danger">{formatFormError(err)}</p>
                      ) : null}
                    </div>
                  )
                }}
              </approleForm.Field>

              <approleForm.Field name="secretId">
                {(field) => (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="approle-secret-id">
                      Secret ID <span className="text-fg-subtle">(optional)</span>
                    </Label>
                    <Input
                      id="approle-secret-id"
                      type="password"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="6a174c20-f6de-a53c-74d2-6018fcceff64"
                      className="font-mono"
                      autoComplete="off"
                    />
                  </div>
                )}
              </approleForm.Field>

              <div className="grid grid-cols-2 gap-3">
                <approleForm.Field name="mount">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="approle-mount">Mount</Label>
                      <Input
                        id="approle-mount"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="approle"
                        className="font-mono"
                      />
                    </div>
                  )}
                </approleForm.Field>
                <approleForm.Field name="namespace">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="approle-ns">
                        Namespace <span className="text-fg-subtle">(optional)</span>
                      </Label>
                      <Input
                        id="approle-ns"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="admin"
                        className="font-mono"
                      />
                    </div>
                  )}
                </approleForm.Field>
              </div>

              <approleForm.Subscribe selector={(s) => [s.isSubmitting]}>
                {([isSubmitting]) => (
                  <Button type="submit" className="w-full" disabled={isSubmitting}>
                    {isSubmitting ? 'Signing in…' : 'Sign in with AppRole'}
                  </Button>
                )}
              </approleForm.Subscribe>
            </form>
          </TabsContent>
        </Tabs>

        {authError ? (
          <p role="alert" className="mt-4 text-sm text-danger">
            {authError}
          </p>
        ) : null}

        <footer className="mt-10 flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
          <span>{health?.version ? `OpenBao v${health.version}` : 'OpenBao'}</span>
          <span aria-hidden>·</span>
          <Link to="/unwrap" className="hover:text-fg-muted">
            Unwrap share link
          </Link>
          <span aria-hidden>·</span>
          <a
            href="/legacy-ui/"
            className="inline-flex items-center gap-1 outline-none hover:text-fg-muted focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            Open legacy UI
            <ExternalLink className="size-3.5" />
          </a>
        </footer>
      </div>
    </div>
  )
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof OpenBaoError) return err.errors[0] || `Sign-in failed (${err.status})`
  if (err instanceof Error && err.message) return err.message
  return fallback
}
