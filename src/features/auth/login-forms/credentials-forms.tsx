import { useForm } from '@tanstack/react-form'
import { useRouter } from '@tanstack/react-router'
import { Eye, EyeOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { setAuthSession } from '@/features/auth/auth-store'
import { OpenBaoClient } from '@/lib/openbao/client'
import { sanitizeRedirectPath } from '@/lib/utils'
import { FieldError } from './field-error'
import {
  approleLoginSchema,
  errorMessage,
  ldapLoginSchema,
  userpassLoginSchema,
  type LoginFormProps,
  type PasswordVisibilityProps,
} from './shared'

type UserpassLoginFormProps = LoginFormProps & PasswordVisibilityProps

export function UserpassLoginForm({
  redirectTo,
  onError,
  showPassword,
  onTogglePassword,
}: UserpassLoginFormProps) {
  const router = useRouter()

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
      onError(null)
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
        onError(errorMessage(err, 'Unable to authenticate with OpenBao'))
      }
    },
  })

  return (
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
              <FieldError touched={field.state.meta.isTouched} error={err} />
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
                  aria-invalid={field.state.meta.isTouched && Boolean(err) ? true : undefined}
                />
                <button
                  type="button"
                  onClick={onTogglePassword}
                  className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-fg-muted outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <FieldError touched={field.state.meta.isTouched} error={err} />
            </div>
          )
        }}
      </userpassForm.Field>

      <div className="grid grid-cols-2 gap-3">
        <userpassForm.Field name="mount" validators={{ onChange: userpassLoginSchema.shape.mount }}>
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
                  aria-invalid={field.state.meta.isTouched && Boolean(err) ? true : undefined}
                />
                <FieldError touched={field.state.meta.isTouched} error={err} />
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
  )
}

type LdapLoginFormProps = LoginFormProps & PasswordVisibilityProps

export function LdapLoginForm({ redirectTo, onError, showPassword }: LdapLoginFormProps) {
  const router = useRouter()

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
      onError(null)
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
        onError(errorMessage(err, 'Unable to authenticate with LDAP'))
      }
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void ldapForm.handleSubmit()
      }}
      className="flex flex-col gap-4"
    >
      <ldapForm.Field name="username" validators={{ onChange: ldapLoginSchema.shape.username }}>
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
              <FieldError touched={field.state.meta.isTouched} error={err} />
            </div>
          )
        }}
      </ldapForm.Field>

      <ldapForm.Field name="password" validators={{ onChange: ldapLoginSchema.shape.password }}>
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
              <FieldError touched={field.state.meta.isTouched} error={err} />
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
  )
}

export function AppRoleLoginForm({ redirectTo, onError }: LoginFormProps) {
  const router = useRouter()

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
      onError(null)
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
        onError(errorMessage(err, 'Unable to authenticate with AppRole'))
      }
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void approleForm.handleSubmit()
      }}
      className="flex flex-col gap-4"
    >
      <approleForm.Field name="roleId" validators={{ onChange: approleLoginSchema.shape.roleId }}>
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
              <FieldError touched={field.state.meta.isTouched} error={err} />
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
  )
}
