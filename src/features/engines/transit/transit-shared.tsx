import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useOpenBaoClient } from '@/features/auth/auth-store'

export type TransitOp = 'encrypt' | 'decrypt' | 'sign' | 'verify' | 'hmac' | 'rewrap'

export interface TransitViewProps {
  mount: string
  selectedKey?: string
  activeOp?: TransitOp
  onSearchChange: (next: { key?: string; op?: TransitOp }) => void
}

const TRANSIT_KEY_TYPES = [
  { value: 'aes256-gcm96', label: 'aes256-gcm96', hint: 'Symmetric encryption and HMAC' },
  { value: 'chacha20-poly1305', label: 'chacha20-poly1305', hint: 'Symmetric encryption and HMAC' },
  { value: 'ed25519', label: 'ed25519', hint: 'Asymmetric signing and verification' },
  { value: 'ecdsa-p256', label: 'ecdsa-p256', hint: 'Asymmetric P-256 signing and verification' },
] as const

type TransitKeyType = (typeof TRANSIT_KEY_TYPES)[number]['value']

const HASH_ALGORITHMS = ['sha2-256', 'sha2-384', 'sha2-512'] as const
export type HashAlgorithm = (typeof HASH_ALGORITHMS)[number]

const createKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Key name is required')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dots, underscores, or hyphens'),
  type: z.enum(['aes256-gcm96', 'chacha20-poly1305', 'ed25519', 'ecdsa-p256']),
})

export const encryptSchema = z.object({
  plaintext: z.string().min(1, 'Plaintext is required'),
  context: z.string(),
})

export const decryptSchema = z.object({
  ciphertext: z
    .string()
    .trim()
    .min(1, 'Ciphertext is required')
    .refine((v) => v.startsWith('vault:v'), 'Ciphertext should begin with “vault:v…”'),
  context: z.string(),
})

export const rewrapSchema = z.object({
  ciphertext: z
    .string()
    .trim()
    .min(1, 'Ciphertext is required')
    .refine((v) => v.startsWith('vault:v'), 'Ciphertext should begin with “vault:v…”'),
  context: z.string(),
})

export const signSchema = z.object({
  input: z.string().min(1, 'Message is required'),
  hashAlgorithm: z.enum(HASH_ALGORITHMS),
})

export const verifySchema = z.object({
  input: z.string().min(1, 'Message is required'),
  signature: z.string().trim().min(1, 'Signature is required'),
  hashAlgorithm: z.enum(HASH_ALGORITHMS),
})

export const hmacSchema = z.object({
  input: z.string().min(1, 'Input is required'),
  algorithm: z.enum(HASH_ALGORITHMS),
})

export function formatFieldError(err: unknown): string {
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

export function isTransitOp(value: unknown): value is TransitOp {
  return (
    value === 'encrypt' ||
    value === 'decrypt' ||
    value === 'sign' ||
    value === 'verify' ||
    value === 'hmac' ||
    value === 'rewrap'
  )
}

export function isHashAlgorithm(value: unknown): value is HashAlgorithm {
  return value === 'sha2-256' || value === 'sha2-384' || value === 'sha2-512'
}

export function FieldError({ message }: { message: string }) {
  return <p className="text-xs text-danger">{message}</p>
}

export function OpError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p className="text-sm text-danger" role="alert">
      {message}
    </p>
  )
}

export function UnsupportedNote({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-warning">{children}</p>
}

export function HashSelect({
  id,
  value,
  onChange,
}: {
  id: string
  value: HashAlgorithm
  onChange: (value: HashAlgorithm) => void
}) {
  return (
    <div className="w-44 space-y-1.5">
      <Label htmlFor={id}>Hash algorithm</Label>
      <Select
        value={value}
        onValueChange={(v) => {
          if (isHashAlgorithm(v)) onChange(v)
        }}
      >
        <SelectTrigger id={id} className="font-mono">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {HASH_ALGORITHMS.map((alg) => (
            <SelectItem key={alg} value={alg} className="font-mono">
              {alg}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function ResultBlock({
  label,
  value,
  meta,
  action,
}: {
  label: string
  value: string
  meta?: string
  action?: React.ReactNode
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-fg-muted">
          {label}
          {meta ? <span className="ml-2 font-mono text-xs text-fg-subtle">{meta}</span> : null}
        </p>
        {action}
      </div>
      <CodeBlock value={value} label={label.toLowerCase()} />
    </div>
  )
}

export function CreateKeyForm({
  mount,
  onCancel,
  onCreated,
}: {
  mount: string
  onCancel: () => void
  onCreated: (name: string) => Promise<void>
}) {
  const client = useOpenBaoClient()
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: { name: '', type: 'aes256-gcm96' as TransitKeyType },
    validators: { onChange: createKeySchema },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      const name = value.name.trim()
      try {
        await client.createTransitKey(mount, name, value.type)
        toast.success(`Created key “${name}”`)
        await onCreated(name)
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Failed to create key')
      }
    },
  })

  return (
    <section className="max-w-2xl rounded-lg border border-hairline px-4 py-4">
      <h2 className="text-base font-medium text-fg">Create key</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="mt-4 space-y-4"
      >
        <form.Field name="name" validators={{ onChange: createKeySchema.shape.name }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-new-name">Name</Label>
                <Input
                  id="transit-new-name"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="payments-pii"
                  className="font-mono"
                  autoFocus
                />
                {field.state.meta.isTouched && err ? (
                  <FieldError message={formatFieldError(err)} />
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <form.Field name="type" validators={{ onChange: createKeySchema.shape.type }}>
          {(field) => {
            const selected = TRANSIT_KEY_TYPES.find((t) => t.value === field.state.value)
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-new-type">Type</Label>
                <Select
                  value={field.state.value}
                  onValueChange={(val) => {
                    const matched = TRANSIT_KEY_TYPES.find((t) => t.value === val)
                    if (matched) field.handleChange(matched.value)
                  }}
                >
                  <SelectTrigger id="transit-new-type" className="font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TRANSIT_KEY_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value} className="font-mono">
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selected ? <p className="text-xs text-fg-subtle">{selected.hint}</p> : null}
              </div>
            )
          }}
        </form.Field>

        <OpError message={submitError} />

        <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
          {([isSubmitting, canSubmit]) => (
            <div className="flex items-center gap-2">
              <Button type="submit" disabled={!canSubmit || isSubmitting}>
                {isSubmitting ? 'Creating…' : 'Create key'}
              </Button>
              <Button type="button" variant="ghost" onClick={onCancel} disabled={isSubmitting}>
                Cancel
              </Button>
            </div>
          )}
        </form.Subscribe>
      </form>
    </section>
  )
}
