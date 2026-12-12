import { z } from 'zod'
import { OpenBaoError } from '@/lib/openbao/client'

export const tokenLoginSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  namespace: z.string(),
})

export const userpassLoginSchema = z.object({
  mount: z.string().min(1, 'Auth mount is required'),
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  namespace: z.string(),
})

export const oidcLoginSchema = z.object({
  mount: z.string().min(1, 'OIDC mount is required'),
  role: z.string(),
  namespace: z.string(),
})

export const ldapLoginSchema = z.object({
  mount: z.string().min(1, 'LDAP mount is required'),
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  namespace: z.string(),
})

export const approleLoginSchema = z.object({
  mount: z.string().min(1, 'AppRole mount is required'),
  roleId: z.string().trim().min(1, 'Role ID is required'),
  secretId: z.string(),
  namespace: z.string(),
})

export interface LoginFormProps {
  redirectTo?: string
  onError: (message: string | null) => void
}

export interface PasswordVisibilityProps {
  showPassword: boolean
  onTogglePassword: () => void
}

export function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof OpenBaoError) return err.errors[0] || `Sign-in failed (${err.status})`
  if (err instanceof Error && err.message) return err.message
  return fallback
}
