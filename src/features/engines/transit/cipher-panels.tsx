import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { ArrowRight } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { decodeUtf8Base64, encodeUtf8Base64 } from '@/lib/openbao/client'
import type { TransitKeyInfo } from '@/lib/openbao/schemas'
import {
  decryptSchema,
  encryptSchema,
  FieldError,
  formatFieldError,
  OpError,
  ResultBlock,
  rewrapSchema,
  UnsupportedNote,
} from './transit-shared'

export function EncryptPanel({
  mount,
  keyName,
  keyInfo,
  onSendToDecrypt,
}: {
  mount: string
  keyName: string
  keyInfo?: TransitKeyInfo
  onSendToDecrypt: (ciphertext: string, context: string) => void
}) {
  const client = useOpenBaoClient()
  const [result, setResult] = useState<{ ciphertext: string; keyVersion?: number } | null>(null)
  const [opError, setOpError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: { plaintext: '', context: '' },
    validators: { onChange: encryptSchema },
    onSubmit: async ({ value }) => {
      setOpError(null)
      try {
        const res = await client.transitEncrypt(
          mount,
          keyName,
          encodeUtf8Base64(value.plaintext),
          value.context.trim() ? encodeUtf8Base64(value.context) : undefined,
        )
        setResult({ ciphertext: res.ciphertext, keyVersion: res.key_version })
        toast.success('Encrypted')
      } catch (err) {
        setOpError(err instanceof Error ? err.message : 'Encryption failed')
      }
    },
  })

  const unsupported =
    keyInfo && keyInfo.name === keyName && !keyInfo.supports_encryption ? keyInfo : null
  const [submittedContext, setSubmittedContext] = useState('')

  return (
    <div className="space-y-4">
      {unsupported ? (
        <UnsupportedNote>
          Key <span className="font-mono">{keyName}</span> ({unsupported.type}) does not support
          encryption. Use a symmetric key, or the Sign tab for asymmetric keys.
        </UnsupportedNote>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setSubmittedContext(form.state.values.context)
          void form.handleSubmit()
        }}
        className="space-y-4"
      >
        <form.Field name="plaintext" validators={{ onChange: encryptSchema.shape.plaintext }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-plaintext">Plaintext</Label>
                <Textarea
                  id="transit-plaintext"
                  rows={4}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="Text to encrypt"
                />
                {field.state.meta.isTouched && err ? (
                  <FieldError message={formatFieldError(err)} />
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <form.Field name="context">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor="transit-enc-context">
                Derivation context{' '}
                <span className="text-fg-subtle">
                  {keyInfo?.derived ? '(required for this key)' : '(optional)'}
                </span>
              </Label>
              <Input
                id="transit-enc-context"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="tenant-42"
                className="font-mono"
              />
            </div>
          )}
        </form.Field>

        <OpError message={opError} />

        <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
          {([isSubmitting, canSubmit]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              {isSubmitting ? 'Encrypting…' : 'Encrypt payload'}
            </Button>
          )}
        </form.Subscribe>
      </form>

      {result ? (
        <ResultBlock
          label="Ciphertext"
          value={result.ciphertext}
          meta={result.keyVersion !== undefined ? `key v${result.keyVersion}` : undefined}
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onSendToDecrypt(result.ciphertext, submittedContext)}
            >
              Send to decrypt
              <ArrowRight />
            </Button>
          }
        />
      ) : null}
    </div>
  )
}

export function DecryptPanel({
  mount,
  keyName,
  keyInfo,
  initialCiphertext,
  initialContext,
}: {
  mount: string
  keyName: string
  keyInfo?: TransitKeyInfo
  initialCiphertext: string
  initialContext: string
}) {
  const client = useOpenBaoClient()
  const [rawBase64Result, setRawBase64Result] = useState<string | null>(null)
  const [showRawBase64, setShowRawBase64] = useState(false)
  const [opError, setOpError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: { ciphertext: initialCiphertext, context: initialContext },
    validators: { onChange: decryptSchema },
    onSubmit: async ({ value }) => {
      setOpError(null)
      try {
        const res = await client.transitDecrypt(
          mount,
          keyName,
          value.ciphertext.trim(),
          value.context.trim() ? encodeUtf8Base64(value.context) : undefined,
        )
        setRawBase64Result(res.plaintext)
        toast.success('Decrypted')
      } catch (err) {
        setOpError(err instanceof Error ? err.message : 'Decryption failed')
      }
    },
  })

  const decodedOutput = useMemo(() => {
    if (rawBase64Result === null) return null
    if (showRawBase64) return { text: rawBase64Result, decodeFailed: false }
    try {
      return { text: decodeUtf8Base64(rawBase64Result), decodeFailed: false }
    } catch {
      return { text: rawBase64Result, decodeFailed: true }
    }
  }, [rawBase64Result, showRawBase64])

  const unsupported =
    keyInfo && keyInfo.name === keyName && !keyInfo.supports_decryption ? keyInfo : null

  return (
    <div className="space-y-4">
      {unsupported ? (
        <UnsupportedNote>
          Key <span className="font-mono">{keyName}</span> ({unsupported.type}) does not support
          decryption.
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
        <form.Field name="ciphertext" validators={{ onChange: decryptSchema.shape.ciphertext }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-ciphertext">Ciphertext</Label>
                <Textarea
                  id="transit-ciphertext"
                  rows={4}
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

        <form.Field name="context">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor="transit-dec-context">
                Derivation context <span className="text-fg-subtle">(optional)</span>
              </Label>
              <Input
                id="transit-dec-context"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="tenant-42"
                className="font-mono"
              />
            </div>
          )}
        </form.Field>

        <OpError message={opError} />

        <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
          {([isSubmitting, canSubmit]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              {isSubmitting ? 'Decrypting…' : 'Decrypt ciphertext'}
            </Button>
          )}
        </form.Subscribe>
      </form>

      {decodedOutput ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-fg-muted">
              Plaintext
              <span className="ml-2 font-mono text-xs text-fg-subtle">
                {showRawBase64 || decodedOutput.decodeFailed ? 'base64' : 'utf-8'}
              </span>
            </p>
            <div className="flex items-center gap-2">
              <Label htmlFor="transit-raw-base64">Raw base64</Label>
              <Switch
                id="transit-raw-base64"
                size="sm"
                checked={showRawBase64}
                onCheckedChange={(checked) => setShowRawBase64(Boolean(checked))}
              />
            </div>
          </div>
          {decodedOutput.decodeFailed ? (
            <p className="text-sm text-warning">Payload is not valid UTF-8, showing raw base64.</p>
          ) : null}
          <CodeBlock value={decodedOutput.text} label="plaintext" />
        </div>
      ) : null}
    </div>
  )
}

export function RewrapPanel({
  mount,
  keyName,
  onSendToDecrypt,
}: {
  mount: string
  keyName: string
  onSendToDecrypt: (ciphertext: string, context: string) => void
}) {
  const client = useOpenBaoClient()
  const [result, setResult] = useState<{ ciphertext: string; keyVersion?: number } | null>(null)
  const [submittedContext, setSubmittedContext] = useState('')
  const [opError, setOpError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: { ciphertext: '', context: '' },
    validators: { onChange: rewrapSchema },
    onSubmit: async ({ value }) => {
      setOpError(null)
      try {
        const res = await client.transitRewrap(
          mount,
          keyName,
          value.ciphertext.trim(),
          value.context.trim() ? encodeUtf8Base64(value.context) : undefined,
        )
        setResult({ ciphertext: res.ciphertext, keyVersion: res.key_version })
        toast.success('Ciphertext rewrapped with the latest key version')
      } catch (err) {
        setOpError(err instanceof Error ? err.message : 'Rewrap failed')
      }
    },
  })

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        Re-encrypts ciphertext under the latest version of this key.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setSubmittedContext(form.state.values.context)
          void form.handleSubmit()
        }}
        className="space-y-4"
      >
        <form.Field name="ciphertext" validators={{ onChange: rewrapSchema.shape.ciphertext }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-rewrap-ciphertext">Ciphertext</Label>
                <Textarea
                  id="transit-rewrap-ciphertext"
                  rows={4}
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

        <form.Field name="context">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor="transit-rewrap-context">
                Derivation context <span className="text-fg-subtle">(optional)</span>
              </Label>
              <Input
                id="transit-rewrap-context"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="tenant-42"
                className="font-mono"
              />
            </div>
          )}
        </form.Field>

        <OpError message={opError} />

        <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
          {([isSubmitting, canSubmit]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              {isSubmitting ? 'Rewrapping…' : 'Rewrap ciphertext'}
            </Button>
          )}
        </form.Subscribe>
      </form>

      {result ? (
        <ResultBlock
          label="Ciphertext"
          value={result.ciphertext}
          meta={result.keyVersion !== undefined ? `key v${result.keyVersion}` : undefined}
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onSendToDecrypt(result.ciphertext, submittedContext)}
            >
              Send to decrypt
              <ArrowRight />
            </Button>
          }
        />
      ) : null}
    </div>
  )
}
