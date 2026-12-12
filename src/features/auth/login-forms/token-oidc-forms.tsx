import { useForm } from '@tanstack/react-form'
import { useRouter } from '@tanstack/react-router'
import { Eye, EyeOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { generateClientNonce, saveOidcPending, setAuthSession } from '@/features/auth/auth-store'
import { OpenBaoClient } from '@/lib/openbao/client'
import { formatFormError, sanitizeRedirectPath } from '@/lib/utils'
import { errorMessage, oidcLoginSchema, tokenLoginSchema, type LoginFormProps } from './shared'

interface TokenLoginFormProps extends LoginFormProps {
  showToken: boolean
  onToggleToken: () => void
}

export function TokenLoginForm({
  redirectTo,
  onError,
  showToken,
  onToggleToken,
}: TokenLoginFormProps) {
  const router = useRouter()

  const tokenForm = useForm({
    defaultValues: {
      token: '',
      namespace: '',
    },
    validators: {
      onSubmit: tokenLoginSchema,
    },
    onSubmit: async ({ value }) => {
      onError(null)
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
        onError(errorMessage(err, 'Unable to verify token against OpenBao'))
      }
    },
  })

  return (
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
                  aria-invalid={field.state.meta.isTouched && Boolean(err) ? true : undefined}
                />
                <button
                  type="button"
                  onClick={onToggleToken}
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
            Local dev? Use token <code className="font-mono text-fg-muted">dev-root-token</code>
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
  )
}

interface OidcLoginFormProps extends LoginFormProps {
  origin: string
}

export function OidcLoginForm({ redirectTo, onError, origin }: OidcLoginFormProps) {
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
      onError(null)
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
        onError(errorMessage(err, 'Failed to initialize OIDC sign-in'))
      }
    },
  })

  return (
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
  )
}
