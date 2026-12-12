import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { encodeUtf8Base64 } from '@/lib/openbao/client'
import type { TransitKeyInfo } from '@/lib/openbao/schemas'
import { cn } from '@/lib/utils'
import {
  FieldError,
  formatFieldError,
  HashSelect,
  hmacSchema,
  OpError,
  ResultBlock,
  signSchema,
  UnsupportedNote,
  verifySchema,
  type HashAlgorithm,
} from './transit-shared'

export function SignPanel({
  mount,
  keyName,
  keyInfo,
}: {
  mount: string
  keyName: string
  keyInfo?: TransitKeyInfo
}) {
  const client = useOpenBaoClient()
  const [result, setResult] = useState<{ signature: string; keyVersion?: number } | null>(null)
  const [opError, setOpError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: { input: '', hashAlgorithm: 'sha2-256' as HashAlgorithm },
    validators: { onChange: signSchema },
    onSubmit: async ({ value }) => {
      setOpError(null)
      try {
        const res = await client.transitSign(
          mount,
          keyName,
          encodeUtf8Base64(value.input),
          value.hashAlgorithm,
        )
        setResult({ signature: res.signature, keyVersion: res.key_version })
        toast.success('Signed')
      } catch (err) {
        setOpError(err instanceof Error ? err.message : 'Signing failed')
      }
    },
  })

  const unsupported =
    keyInfo && keyInfo.name === keyName && !keyInfo.supports_signing ? keyInfo : null

  return (
    <div className="space-y-4">
      {unsupported ? (
        <UnsupportedNote>
          Key <span className="font-mono">{keyName}</span> ({unsupported.type}) does not support
          signing. Use an <span className="font-mono">ed25519</span> or{' '}
          <span className="font-mono">ecdsa-p256</span> key.
        </UnsupportedNote>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="space-y-4"
      >
        <form.Field name="input" validators={{ onChange: signSchema.shape.input }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-sign-input">Message</Label>
                <Textarea
                  id="transit-sign-input"
                  rows={4}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="Message to sign"
                />
                {field.state.meta.isTouched && err ? (
                  <FieldError message={formatFieldError(err)} />
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <form.Field name="hashAlgorithm">
            {(field) => (
              <HashSelect
                id="transit-sign-hash"
                value={field.state.value}
                onChange={field.handleChange}
              />
            )}
          </form.Field>

          <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
            {([isSubmitting, canSubmit]) => (
              <Button type="submit" disabled={!canSubmit || isSubmitting}>
                {isSubmitting ? 'Signing…' : 'Sign message'}
              </Button>
            )}
          </form.Subscribe>
        </div>
      </form>

      <OpError message={opError} />

      {result ? (
        <ResultBlock
          label="Signature"
          value={result.signature}
          meta={result.keyVersion !== undefined ? `key v${result.keyVersion}` : undefined}
        />
      ) : null}
    </div>
  )
}

export function VerifyPanel({
  mount,
  keyName,
  keyInfo,
}: {
  mount: string
  keyName: string
  keyInfo?: TransitKeyInfo
}) {
  const client = useOpenBaoClient()
  const [outcome, setOutcome] = useState<boolean | null>(null)
  const [opError, setOpError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: {
      input: '',
      signature: '',
      hashAlgorithm: 'sha2-256' as HashAlgorithm,
    },
    validators: { onChange: verifySchema },
    onSubmit: async ({ value }) => {
      setOpError(null)
      setOutcome(null)
      try {
        const valid = await client.transitVerify(
          mount,
          keyName,
          encodeUtf8Base64(value.input),
          value.signature.trim(),
          value.hashAlgorithm,
        )
        setOutcome(valid)
      } catch (err) {
        setOpError(err instanceof Error ? err.message : 'Verification failed')
      }
    },
  })

  const unsupported =
    keyInfo && keyInfo.name === keyName && !keyInfo.supports_signing ? keyInfo : null

  return (
    <div className="space-y-4">
      {unsupported ? (
        <UnsupportedNote>
          Key <span className="font-mono">{keyName}</span> ({unsupported.type}) does not support
          signing.
        </UnsupportedNote>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="space-y-4"
      >
        <form.Field name="input" validators={{ onChange: verifySchema.shape.input }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-verify-input">Message</Label>
                <Textarea
                  id="transit-verify-input"
                  rows={3}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="Original message"
                />
                {field.state.meta.isTouched && err ? (
                  <FieldError message={formatFieldError(err)} />
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <form.Field name="signature" validators={{ onChange: verifySchema.shape.signature }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-verify-signature">Signature</Label>
                <Input
                  id="transit-verify-signature"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="vault:v1:…"
                  className="font-mono"
                />
                {field.state.meta.isTouched && err ? (
                  <FieldError message={formatFieldError(err)} />
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <form.Field name="hashAlgorithm">
            {(field) => (
              <HashSelect
                id="transit-verify-hash"
                value={field.state.value}
                onChange={field.handleChange}
              />
            )}
          </form.Field>

          <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
            {([isSubmitting, canSubmit]) => (
              <Button type="submit" variant="secondary" disabled={!canSubmit || isSubmitting}>
                {isSubmitting ? 'Verifying…' : 'Verify signature'}
              </Button>
            )}
          </form.Subscribe>
        </div>
      </form>

      <OpError message={opError} />

      {outcome !== null ? (
        <p className={cn('text-sm', outcome ? 'text-success' : 'text-danger')} role="status">
          {outcome
            ? 'Signature is valid for this message and key.'
            : 'Signature does not match this message and key.'}
        </p>
      ) : null}
    </div>
  )
}

export function HmacPanel({ mount, keyName }: { mount: string; keyName: string }) {
  const client = useOpenBaoClient()
  const [result, setResult] = useState<{ hmac: string; algorithm: HashAlgorithm } | null>(null)
  const [opError, setOpError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: { input: '', algorithm: 'sha2-256' as HashAlgorithm },
    validators: { onChange: hmacSchema },
    onSubmit: async ({ value }) => {
      setOpError(null)
      try {
        const res = await client.transitHmac(
          mount,
          keyName,
          encodeUtf8Base64(value.input),
          value.algorithm,
        )
        setResult({ hmac: res.hmac, algorithm: value.algorithm })
        toast.success('HMAC generated')
      } catch (err) {
        setOpError(err instanceof Error ? err.message : 'HMAC generation failed')
      }
    },
  })

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="space-y-4"
      >
        <form.Field name="input" validators={{ onChange: hmacSchema.shape.input }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-hmac-input">Input</Label>
                <Textarea
                  id="transit-hmac-input"
                  rows={4}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="Input to authenticate"
                />
                {field.state.meta.isTouched && err ? (
                  <FieldError message={formatFieldError(err)} />
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <form.Field name="algorithm">
            {(field) => (
              <HashSelect
                id="transit-hmac-algorithm"
                value={field.state.value}
                onChange={field.handleChange}
              />
            )}
          </form.Field>

          <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
            {([isSubmitting, canSubmit]) => (
              <Button type="submit" disabled={!canSubmit || isSubmitting}>
                {isSubmitting ? 'Generating…' : 'Generate HMAC'}
              </Button>
            )}
          </form.Subscribe>
        </div>
      </form>

      <OpError message={opError} />

      {result ? <ResultBlock label="HMAC" value={result.hmac} meta={result.algorithm} /> : null}
    </div>
  )
}
