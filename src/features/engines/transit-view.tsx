import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileCode2,
  Fingerprint,
  Hash,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Unlock,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CodeBlock } from '@/components/ui/code-block'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { decodeUtf8Base64, encodeUtf8Base64, OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { TransitKeyInfo } from '@/lib/openbao/schemas'
import { cn, normalizeMountPath } from '@/lib/utils'

export type TransitOp = 'encrypt' | 'decrypt' | 'sign' | 'hmac'

export interface TransitViewProps {
  mount: string
  selectedKey?: string
  activeOp?: TransitOp
  onSearchChange: (next: { key?: string; op?: TransitOp }) => void
}

const TRANSIT_KEY_TYPES = [
  { value: 'aes256-gcm96', label: 'aes256-gcm96', hint: 'Symmetric AEAD encryption & HMAC' },
  { value: 'chacha20-poly1305', label: 'chacha20-poly1305', hint: 'Symmetric AEAD cipher & HMAC' },
  { value: 'ed25519', label: 'ed25519', hint: 'Asymmetric EdDSA signing & verification' },
  {
    value: 'ecdsa-p256',
    label: 'ecdsa-p256',
    hint: 'Asymmetric NIST P-256 signing & verification',
  },
] as const

const HASH_ALGORITHMS = ['sha2-256', 'sha2-384', 'sha2-512'] as const

const createKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Key name is required')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dots, underscores, or hyphens'),
  type: z.enum(['aes256-gcm96', 'chacha20-poly1305', 'ed25519', 'ecdsa-p256']),
})

const encryptSchema = z.object({
  plaintext: z.string().min(1, 'Plaintext is required'),
  context: z.string(),
})

const decryptSchema = z.object({
  ciphertext: z
    .string()
    .trim()
    .min(1, 'Ciphertext is required')
    .refine((v) => v.startsWith('vault:v'), 'Ciphertext should begin with "vault:v…"'),
  context: z.string(),
})

const signSchema = z.object({
  input: z.string().min(1, 'Payload to sign is required'),
  hashAlgorithm: z.enum(['sha2-256', 'sha2-384', 'sha2-512']),
})

const verifySchema = z.object({
  input: z.string().min(1, 'Original payload is required'),
  signature: z.string().trim().min(1, 'Signature is required'),
  hashAlgorithm: z.enum(['sha2-256', 'sha2-384', 'sha2-512']),
})

const hmacSchema = z.object({
  input: z.string().min(1, 'Input payload is required'),
  algorithm: z.enum(['sha2-256', 'sha2-384', 'sha2-512']),
})

function formatFieldError(err: unknown): string {
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

function isTransitOp(value: unknown): value is TransitOp {
  return value === 'encrypt' || value === 'decrypt' || value === 'sign' || value === 'hmac'
}

function isHashAlgorithm(value: unknown): value is (typeof HASH_ALGORITHMS)[number] {
  return value === 'sha2-256' || value === 'sha2-384' || value === 'sha2-512'
}

export function TransitView({
  mount,
  selectedKey,
  activeOp = 'encrypt',
  onSearchChange,
}: TransitViewProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const cleanMount = normalizeMountPath(mount)

  const [keyFilter, setKeyFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [prefillCiphertext, setPrefillCiphertext] = useState<{
    ciphertext: string
    context: string
    nonce: number
  } | null>(null)

  const keysQuery = useQuery(baoQueries.transitKeys(client, cleanMount))
  const keys = useMemo(
    () => [...(keysQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [keysQuery.data],
  )

  const filteredKeys = useMemo(() => {
    const q = keyFilter.trim().toLowerCase()
    if (!q) return keys
    return keys.filter((k) => k.toLowerCase().includes(q))
  }, [keys, keyFilter])

  const effectiveKey = selectedKey || keys[0] || ''

  const keyInfoQuery = useQuery({
    ...baoQueries.transitKey(client, cleanMount, effectiveKey),
    enabled: Boolean(effectiveKey),
  })

  async function handleRotateKey() {
    if (!effectiveKey || rotating) return
    setRotating(true)
    try {
      await client.rotateTransitKey(cleanMount, effectiveKey)
      await queryClient.invalidateQueries({
        queryKey: baoQueryKeys.transitKey(cleanMount, effectiveKey),
      })
      toast.success(`Rotated key "${effectiveKey}" to a new version`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to rotate transit key')
    } finally {
      setRotating(false)
    }
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <Badge variant="info">Transit Engine</Badge>
              <Badge variant="outline" className="font-mono text-[10px]">
                {cleanMount}/
              </Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg">
              Transit Cryptographic Workbench
            </h1>
            <p className="mt-1 text-xs text-fg-muted">
              Encryption-as-a-service for envelope encryption, decryption, digital signatures,
              HMACs, and seamless key rotation.
            </p>
          </div>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            Create Key
          </Button>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Rail: Keys & Key Metadata */}
          <div className="space-y-4 lg:col-span-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <FileCode2 className="size-4 text-env-dev" />
                    Transit Keys ({keys.length})
                  </CardTitle>
                  <CardDescription>{cleanMount}/keys</CardDescription>
                </div>
                <Button size="xs" variant="outline" onClick={() => setCreateOpen(true)}>
                  <Plus className="size-3" />
                  New
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
                  <Input
                    value={keyFilter}
                    onChange={(e) => setKeyFilter(e.target.value)}
                    placeholder="Filter keys…"
                    className="h-8 pl-8 text-xs"
                  />
                </div>

                {keysQuery.isLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-9 rounded-lg" />
                    <Skeleton className="h-9 rounded-lg" />
                    <Skeleton className="h-9 rounded-lg" />
                  </div>
                ) : keysQuery.isError ? (
                  <div className="rounded-lg border border-danger/35 bg-danger/10 p-3 text-xs text-danger">
                    {keysQuery.error instanceof OpenBaoError && keysQuery.error.isPermissionDenied
                      ? `Permission denied listing ${cleanMount}/keys.`
                      : keysQuery.error instanceof Error
                        ? keysQuery.error.message
                        : 'Failed to list transit keys'}
                  </div>
                ) : filteredKeys.length === 0 ? (
                  <div className="py-6 text-center text-xs text-fg-subtle">
                    {keys.length === 0 ? 'No transit keys yet.' : 'No matching keys.'}
                  </div>
                ) : (
                  <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
                    {filteredKeys.map((name) => {
                      const active = name === effectiveKey
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => onSearchChange({ key: name, op: activeOp })}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                            active
                              ? 'border-accent/45 bg-accent-soft text-accent'
                              : 'border-transparent bg-canvas/50 text-fg-muted hover:border-hairline hover:bg-surface-elevated hover:text-fg',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <KeyRound className="size-3.5 shrink-0" />
                            <span className="truncate font-mono font-medium">{name}</span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Key Details Card */}
            {effectiveKey ? (
              <Card>
                <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
                  <div className="min-w-0">
                    <CardTitle className="truncate font-mono text-sm">{effectiveKey}</CardTitle>
                    <CardDescription>Key parameters &amp; capabilities</CardDescription>
                  </div>
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={rotating || keyInfoQuery.isLoading}
                    onClick={() => void handleRotateKey()}
                  >
                    <RefreshCw className={cn('size-3', rotating && 'animate-spin')} />
                    Rotate Key
                  </Button>
                </CardHeader>
                <CardContent>
                  {keyInfoQuery.isLoading ? (
                    <div className="space-y-2">
                      <Skeleton className="h-5 w-32" />
                      <Skeleton className="h-14 w-full" />
                    </div>
                  ) : keyInfoQuery.isError ? (
                    <p className="text-xs text-danger">
                      {keyInfoQuery.error instanceof Error
                        ? keyInfoQuery.error.message
                        : 'Unable to read key metadata'}
                    </p>
                  ) : keyInfoQuery.data ? (
                    <TransitKeyDetails info={keyInfoQuery.data} />
                  ) : null}
                </CardContent>
              </Card>
            ) : null}
          </div>

          {/* Main Workbench */}
          <div className="lg:col-span-8">
            {!effectiveKey ? (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                  <KeyRound className="mb-2 size-7 text-fg-subtle" />
                  <p className="text-sm font-medium text-fg">Select or create a transit key</p>
                  <p className="mt-1 max-w-sm text-xs text-fg-muted">
                    Choose a key from the left rail to run Encrypt, Decrypt, Sign &amp; Verify, or
                    HMAC operations.
                  </p>
                  <Button size="sm" className="mt-4" onClick={() => setCreateOpen(true)}>
                    <Plus className="size-3.5" />
                    Create Transit Key
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <span>Crypto Operations</span>
                      <Badge variant="outline" className="font-mono">
                        {effectiveKey}
                      </Badge>
                    </CardTitle>
                    <CardDescription>
                      UTF-8 inputs are automatically Base64-encoded before calling OpenBao Transit.
                    </CardDescription>
                  </div>
                  {keyInfoQuery.data ? (
                    <Badge variant="secondary" className="font-mono">
                      v{keyInfoQuery.data.latest_version} · {keyInfoQuery.data.type}
                    </Badge>
                  ) : null}
                </CardHeader>
                <CardContent>
                  <Tabs
                    value={activeOp}
                    onValueChange={(next) => {
                      if (isTransitOp(next)) {
                        onSearchChange({ key: effectiveKey, op: next })
                      }
                    }}
                  >
                    <TabsList className="grid w-full grid-cols-4">
                      <TabsTrigger value="encrypt">
                        <Lock className="size-3.5" />
                        Encrypt
                      </TabsTrigger>
                      <TabsTrigger value="decrypt">
                        <Unlock className="size-3.5" />
                        Decrypt
                      </TabsTrigger>
                      <TabsTrigger value="sign">
                        <Fingerprint className="size-3.5" />
                        Sign &amp; Verify
                      </TabsTrigger>
                      <TabsTrigger value="hmac">
                        <Hash className="size-3.5" />
                        HMAC
                      </TabsTrigger>
                    </TabsList>

                    <TabsContent value="encrypt">
                      <EncryptPanel
                        key={`enc:${cleanMount}:${effectiveKey}`}
                        mount={cleanMount}
                        keyName={effectiveKey}
                        keyInfo={keyInfoQuery.data}
                        onSendToDecrypt={(ciphertext, context) => {
                          setPrefillCiphertext({ ciphertext, context, nonce: Date.now() })
                          onSearchChange({ key: effectiveKey, op: 'decrypt' })
                        }}
                      />
                    </TabsContent>

                    <TabsContent value="decrypt">
                      <DecryptPanel
                        key={`dec:${cleanMount}:${effectiveKey}:${prefillCiphertext?.nonce ?? 0}`}
                        mount={cleanMount}
                        keyName={effectiveKey}
                        keyInfo={keyInfoQuery.data}
                        initialCiphertext={prefillCiphertext?.ciphertext ?? ''}
                        initialContext={prefillCiphertext?.context ?? ''}
                      />
                    </TabsContent>

                    <TabsContent value="sign">
                      <SignVerifyPanel
                        key={`sign:${cleanMount}:${effectiveKey}`}
                        mount={cleanMount}
                        keyName={effectiveKey}
                        keyInfo={keyInfoQuery.data}
                      />
                    </TabsContent>

                    <TabsContent value="hmac">
                      <HmacPanel
                        key={`hmac:${cleanMount}:${effectiveKey}`}
                        mount={cleanMount}
                        keyName={effectiveKey}
                      />
                    </TabsContent>
                  </Tabs>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>

      {/* Create Key Modal */}
      {createOpen ? (
        <CreateTransitKeyDialog
          mount={cleanMount}
          onClose={() => setCreateOpen(false)}
          onCreated={async (name) => {
            await queryClient.invalidateQueries({ queryKey: baoQueryKeys.transitKeys(cleanMount) })
            onSearchChange({ key: name, op: activeOp })
            setCreateOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}

function TransitKeyDetails({ info }: { info: TransitKeyInfo }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Key Type
          </div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-fg">{info.type}</div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Latest Version
          </div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-fg tabular-nums">
            v{info.latest_version}
          </div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Min Decryption
          </div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-fg tabular-nums">
            v{info.min_decryption_version}
          </div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Min Encryption
          </div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-fg tabular-nums">
            {info.min_encryption_version > 0 ? `v${info.min_encryption_version}` : 'Any'}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 text-[10px] font-semibold tracking-wider text-fg-subtle uppercase">
          Capabilities
        </div>
        <div className="flex flex-wrap gap-1.5">
          {info.supports_encryption ? <Badge variant="success">Encrypt</Badge> : null}
          {info.supports_decryption ? <Badge variant="info">Decrypt</Badge> : null}
          {info.supports_signing ? <Badge variant="default">Sign / Verify</Badge> : null}
          {info.supports_derivation ? <Badge variant="secondary">Derive</Badge> : null}
          {info.derived ? <Badge variant="warning">Derived Context</Badge> : null}
          {info.exportable ? <Badge variant="warning">Exportable</Badge> : null}
          <Badge variant="outline">HMAC</Badge>
        </div>
      </div>
    </div>
  )
}

function EncryptPanel({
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
  const [result, setResult] = useState<{
    ciphertext: string
    keyVersion?: number
    context: string
  } | null>(null)
  const [opError, setOpError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: {
      plaintext: '',
      context: '',
    },
    validators: {
      onChange: encryptSchema,
    },
    onSubmit: async ({ value }) => {
      setOpError(null)
      try {
        const plaintextB64 = encodeUtf8Base64(value.plaintext)
        const contextB64 = value.context.trim() ? encodeUtf8Base64(value.context) : undefined
        const res = await client.transitEncrypt(mount, keyName, plaintextB64, contextB64)
        setResult({
          ciphertext: res.ciphertext,
          keyVersion: res.key_version,
          context: value.context,
        })
        toast.success('Plaintext encrypted')
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Encryption failed'
        setOpError(msg)
        toast.error(msg)
      }
    },
  })

  return (
    <div className="space-y-4 pt-2">
      {keyInfo && !keyInfo.supports_encryption ? (
        <div className="flex items-start gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            Key <code className="font-mono">{keyName}</code> ({keyInfo.type}) does not support
            encryption. Select a symmetric key (e.g. <code className="font-mono">aes256-gcm96</code>
            ) or use the Sign &amp; Verify tab.
          </span>
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="space-y-4"
      >
        <form.Field name="plaintext" validators={{ onChange: encryptSchema.shape.plaintext }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="space-y-1.5">
                <Label htmlFor="transit-plaintext">Plaintext (UTF-8)</Label>
                <Textarea
                  id="transit-plaintext"
                  rows={4}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="Enter sensitive UTF-8 payload to encrypt…"
                  className="font-mono text-xs"
                />
                {field.state.meta.isTouched && err ? (
                  <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <form.Field name="context">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor="transit-enc-ctx">
                Derivation Context{' '}
                <span className="text-fg-subtle">
                  ({keyInfo?.derived ? 'required for derived key' : 'optional'})
                </span>
              </Label>
              <Input
                id="transit-enc-ctx"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="tenant-42"
                className="font-mono text-xs"
              />
            </div>
          )}
        </form.Field>

        {opError ? (
          <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
            {opError}
          </div>
        ) : null}

        <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
          {([isSubmitting, canSubmit]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              <Lock className="size-3.5" />
              {isSubmitting ? 'Encrypting…' : 'Encrypt Payload'}
            </Button>
          )}
        </form.Subscribe>
      </form>

      {result ? (
        <div className="space-y-2.5 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="success">Encrypted</Badge>
              {result.keyVersion !== undefined ? (
                <Badge variant="outline" className="font-mono">
                  key v{result.keyVersion}
                </Badge>
              ) : null}
            </div>
            <Button
              size="xs"
              variant="outline"
              onClick={() => onSendToDecrypt(result.ciphertext, result.context)}
            >
              Send to Decrypt
              <ArrowRight className="size-3" />
            </Button>
          </div>
          <CodeBlock value={result.ciphertext} label="ciphertext" />
        </div>
      ) : null}
    </div>
  )
}

function DecryptPanel({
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
    defaultValues: {
      ciphertext: initialCiphertext,
      context: initialContext,
    },
    validators: {
      onChange: decryptSchema,
    },
    onSubmit: async ({ value }) => {
      setOpError(null)
      try {
        const contextB64 = value.context.trim() ? encodeUtf8Base64(value.context) : undefined
        const res = await client.transitDecrypt(mount, keyName, value.ciphertext.trim(), contextB64)
        setRawBase64Result(res.plaintext)
        toast.success('Ciphertext decrypted')
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Decryption failed'
        setOpError(msg)
        toast.error(msg)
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

  return (
    <div className="space-y-4 pt-2">
      {keyInfo && !keyInfo.supports_decryption ? (
        <div className="flex items-start gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            Key <code className="font-mono">{keyName}</code> ({keyInfo.type}) does not support
            decryption.
          </span>
        </div>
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
                  placeholder="vault:v1:8SDd3WHDOjf7uh69..."
                  className="font-mono text-xs"
                />
                {field.state.meta.isTouched && err ? (
                  <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <form.Field name="context">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor="transit-dec-ctx">
                Derivation Context <span className="text-fg-subtle">(optional)</span>
              </Label>
              <Input
                id="transit-dec-ctx"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="tenant-42"
                className="font-mono text-xs"
              />
            </div>
          )}
        </form.Field>

        {opError ? (
          <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
            {opError}
          </div>
        ) : null}

        <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
          {([isSubmitting, canSubmit]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              <Unlock className="size-3.5" />
              {isSubmitting ? 'Decrypting…' : 'Decrypt Ciphertext'}
            </Button>
          )}
        </form.Subscribe>
      </form>

      {decodedOutput ? (
        <div className="space-y-2.5 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="success">Decrypted</Badge>
            <div className="flex items-center gap-2">
              <Label htmlFor="raw-b64-toggle" className="cursor-pointer text-[11px]">
                Raw Base64
              </Label>
              <Switch
                id="raw-b64-toggle"
                size="sm"
                checked={showRawBase64}
                onCheckedChange={(checked) => setShowRawBase64(Boolean(checked))}
              />
            </div>
          </div>
          {decodedOutput.decodeFailed ? (
            <p className="text-[11px] text-warning">
              Payload is not valid UTF-8; displaying raw Base64.
            </p>
          ) : null}
          <CodeBlock
            value={decodedOutput.text}
            label={
              showRawBase64 || decodedOutput.decodeFailed
                ? 'plaintext (base64)'
                : 'plaintext (utf-8)'
            }
          />
        </div>
      ) : null}
    </div>
  )
}

function SignVerifyPanel({
  mount,
  keyName,
  keyInfo,
}: {
  mount: string
  keyName: string
  keyInfo?: TransitKeyInfo
}) {
  const client = useOpenBaoClient()
  const [signedResult, setSignedResult] = useState<{
    signature: string
    keyVersion?: number
    input: string
    hashAlgorithm: (typeof HASH_ALGORITHMS)[number]
  } | null>(null)
  const [signError, setSignError] = useState<string | null>(null)
  const [verifyOutcome, setVerifyOutcome] = useState<boolean | null>(null)
  const [verifyError, setVerifyError] = useState<string | null>(null)

  const signForm = useForm({
    defaultValues: {
      input: '',
      hashAlgorithm: 'sha2-256' as (typeof HASH_ALGORITHMS)[number],
    },
    validators: {
      onChange: signSchema,
    },
    onSubmit: async ({ value }) => {
      setSignError(null)
      try {
        const inputB64 = encodeUtf8Base64(value.input)
        const res = await client.transitSign(mount, keyName, inputB64, value.hashAlgorithm)
        setSignedResult({
          signature: res.signature,
          keyVersion: res.key_version,
          input: value.input,
          hashAlgorithm: value.hashAlgorithm,
        })
        toast.success('Signature generated')
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Signing failed'
        setSignError(msg)
        toast.error(msg)
      }
    },
  })

  const verifyForm = useForm({
    defaultValues: {
      input: '',
      signature: '',
      hashAlgorithm: 'sha2-256' as (typeof HASH_ALGORITHMS)[number],
    },
    validators: {
      onChange: verifySchema,
    },
    onSubmit: async ({ value }) => {
      setVerifyError(null)
      setVerifyOutcome(null)
      try {
        const inputB64 = encodeUtf8Base64(value.input)
        const valid = await client.transitVerify(
          mount,
          keyName,
          inputB64,
          value.signature.trim(),
          value.hashAlgorithm,
        )
        setVerifyOutcome(valid)
        if (valid) {
          toast.success('Signature is valid')
        } else {
          toast.error('Signature verification failed')
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Verification failed'
        setVerifyError(msg)
        toast.error(msg)
      }
    },
  })

  async function handleQuickVerify() {
    if (!signedResult) return
    verifyForm.setFieldValue('input', signedResult.input)
    verifyForm.setFieldValue('signature', signedResult.signature)
    verifyForm.setFieldValue('hashAlgorithm', signedResult.hashAlgorithm)
    setVerifyError(null)
    setVerifyOutcome(null)
    try {
      const valid = await client.transitVerify(
        mount,
        keyName,
        encodeUtf8Base64(signedResult.input),
        signedResult.signature,
        signedResult.hashAlgorithm,
      )
      setVerifyOutcome(valid)
      toast.success(valid ? 'Quick verify passed' : 'Signature did not match')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Quick verify failed'
      setVerifyError(msg)
      toast.error(msg)
    }
  }

  return (
    <div className="space-y-6 pt-2">
      {keyInfo && !keyInfo.supports_signing ? (
        <div className="flex items-start gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            Key <code className="font-mono">{keyName}</code> ({keyInfo.type}) does not support
            asymmetric signing. Create or select an <code className="font-mono">ed25519</code> or{' '}
            <code className="font-mono">ecdsa-p256</code> key.
          </span>
        </div>
      ) : null}

      {/* Sign Section */}
      <div className="space-y-4 rounded-xl border border-hairline bg-canvas/40 p-4">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold tracking-tight text-fg">1. Sign Payload</h4>
          <Badge variant="outline" className="font-mono text-[10px]">
            POST /sign/{keyName}
          </Badge>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void signForm.handleSubmit()
          }}
          className="space-y-3"
        >
          <signForm.Field name="input" validators={{ onChange: signSchema.shape.input }}>
            {(field) => {
              const err = field.state.meta.errors[0]
              return (
                <div className="space-y-1.5">
                  <Label htmlFor="sign-input">Message (UTF-8)</Label>
                  <Textarea
                    id="sign-input"
                    rows={3}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="Payload to sign…"
                    className="font-mono text-xs"
                  />
                  {field.state.meta.isTouched && err ? (
                    <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                  ) : null}
                </div>
              )
            }}
          </signForm.Field>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <signForm.Field name="hashAlgorithm">
              {(field) => (
                <div className="w-44 space-y-1.5">
                  <Label htmlFor="sign-hash">Hash Algorithm</Label>
                  <Select
                    value={field.state.value}
                    onValueChange={(v) => {
                      if (isHashAlgorithm(v)) field.handleChange(v)
                    }}
                  >
                    <SelectTrigger id="sign-hash" className="h-8 font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {HASH_ALGORITHMS.map((alg) => (
                        <SelectItem key={alg} value={alg} className="font-mono text-xs">
                          {alg}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </signForm.Field>

            <signForm.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
              {([isSubmitting, canSubmit]) => (
                <Button type="submit" size="sm" disabled={!canSubmit || isSubmitting}>
                  <Fingerprint className="size-3.5" />
                  {isSubmitting ? 'Signing…' : 'Sign Message'}
                </Button>
              )}
            </signForm.Subscribe>
          </div>
        </form>

        {signError ? (
          <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
            {signError}
          </div>
        ) : null}

        {signedResult ? (
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="success">Signed</Badge>
                {signedResult.keyVersion !== undefined ? (
                  <Badge variant="outline" className="font-mono">
                    v{signedResult.keyVersion}
                  </Badge>
                ) : null}
              </div>
              <Button size="xs" variant="secondary" onClick={() => void handleQuickVerify()}>
                <ShieldCheck className="size-3.5 text-accent" />
                Quick Verify Signature
              </Button>
            </div>
            <CodeBlock value={signedResult.signature} label="signature" />
          </div>
        ) : null}
      </div>

      {/* Verify Section */}
      <div className="space-y-4 rounded-xl border border-hairline bg-canvas/40 p-4">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold tracking-tight text-fg">2. Verify Signature</h4>
          <Badge variant="outline" className="font-mono text-[10px]">
            POST /verify/{keyName}
          </Badge>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void verifyForm.handleSubmit()
          }}
          className="space-y-3"
        >
          <verifyForm.Field name="input" validators={{ onChange: verifySchema.shape.input }}>
            {(field) => {
              const err = field.state.meta.errors[0]
              return (
                <div className="space-y-1.5">
                  <Label htmlFor="verify-input">Original Message (UTF-8)</Label>
                  <Textarea
                    id="verify-input"
                    rows={2}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="Original plaintext message…"
                    className="font-mono text-xs"
                  />
                  {field.state.meta.isTouched && err ? (
                    <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                  ) : null}
                </div>
              )
            }}
          </verifyForm.Field>

          <verifyForm.Field
            name="signature"
            validators={{ onChange: verifySchema.shape.signature }}
          >
            {(field) => {
              const err = field.state.meta.errors[0]
              return (
                <div className="space-y-1.5">
                  <Label htmlFor="verify-sig">Signature</Label>
                  <Input
                    id="verify-sig"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="vault:v1:..."
                    className="font-mono text-xs"
                  />
                  {field.state.meta.isTouched && err ? (
                    <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                  ) : null}
                </div>
              )
            }}
          </verifyForm.Field>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <verifyForm.Field name="hashAlgorithm">
              {(field) => (
                <div className="w-44 space-y-1.5">
                  <Label htmlFor="verify-hash">Hash Algorithm</Label>
                  <Select
                    value={field.state.value}
                    onValueChange={(v) => {
                      if (isHashAlgorithm(v)) field.handleChange(v)
                    }}
                  >
                    <SelectTrigger id="verify-hash" className="h-8 font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {HASH_ALGORITHMS.map((alg) => (
                        <SelectItem key={alg} value={alg} className="font-mono text-xs">
                          {alg}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </verifyForm.Field>

            <verifyForm.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
              {([isSubmitting, canSubmit]) => (
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={!canSubmit || isSubmitting}
                >
                  <ShieldCheck className="size-3.5" />
                  {isSubmitting ? 'Verifying…' : 'Verify Signature'}
                </Button>
              )}
            </verifyForm.Subscribe>
          </div>
        </form>

        {verifyError ? (
          <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
            {verifyError}
          </div>
        ) : null}

        {verifyOutcome !== null ? (
          <div
            className={cn(
              'flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium',
              verifyOutcome
                ? 'border-success/35 bg-success/10 text-success'
                : 'border-danger/35 bg-danger/10 text-danger',
            )}
          >
            {verifyOutcome ? (
              <>
                <CheckCircle2 className="size-4 shrink-0" />
                Signature is cryptographically valid for this payload and key.
              </>
            ) : (
              <>
                <XCircle className="size-4 shrink-0" />
                Invalid signature — payload or signature does not match key &ldquo;{keyName}&rdquo;.
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function HmacPanel({ mount, keyName }: { mount: string; keyName: string }) {
  const client = useOpenBaoClient()
  const [hmacResult, setHmacResult] = useState<{ hmac: string; algorithm: string } | null>(null)
  const [opError, setOpError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: {
      input: '',
      algorithm: 'sha2-256' as (typeof HASH_ALGORITHMS)[number],
    },
    validators: {
      onChange: hmacSchema,
    },
    onSubmit: async ({ value }) => {
      setOpError(null)
      try {
        const inputB64 = encodeUtf8Base64(value.input)
        const res = await client.transitHmac(mount, keyName, inputB64, value.algorithm)
        setHmacResult({ hmac: res.hmac, algorithm: value.algorithm })
        toast.success('HMAC digest generated')
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'HMAC generation failed'
        setOpError(msg)
        toast.error(msg)
      }
    },
  })

  return (
    <div className="space-y-4 pt-2">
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
                <Label htmlFor="hmac-input">Payload (UTF-8)</Label>
                <Textarea
                  id="hmac-input"
                  rows={4}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="Webhook body or message to authenticate…"
                  className="font-mono text-xs"
                />
                {field.state.meta.isTouched && err ? (
                  <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                ) : null}
              </div>
            )
          }}
        </form.Field>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <form.Field name="algorithm">
            {(field) => (
              <div className="w-48 space-y-1.5">
                <Label htmlFor="hmac-alg">Hash Algorithm</Label>
                <Select
                  value={field.state.value}
                  onValueChange={(v) => {
                    if (isHashAlgorithm(v)) field.handleChange(v)
                  }}
                >
                  <SelectTrigger id="hmac-alg" className="h-8 font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {HASH_ALGORITHMS.map((alg) => (
                      <SelectItem key={alg} value={alg} className="font-mono text-xs">
                        {alg}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </form.Field>

          <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
            {([isSubmitting, canSubmit]) => (
              <Button type="submit" disabled={!canSubmit || isSubmitting}>
                <Hash className="size-3.5" />
                {isSubmitting ? 'Computing…' : 'Generate HMAC'}
              </Button>
            )}
          </form.Subscribe>
        </div>
      </form>

      {opError ? (
        <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
          {opError}
        </div>
      ) : null}

      {hmacResult ? (
        <div className="space-y-2 pt-2">
          <Badge variant="success">HMAC Computed</Badge>
          <CodeBlock value={hmacResult.hmac} label={`hmac (${hmacResult.algorithm})`} />
        </div>
      ) : null}
    </div>
  )
}

function CreateTransitKeyDialog({
  mount,
  onClose,
  onCreated,
}: {
  mount: string
  onClose: () => void
  onCreated: (name: string) => Promise<void>
}) {
  const client = useOpenBaoClient()

  const form = useForm({
    defaultValues: {
      name: '',
      type: 'aes256-gcm96' as (typeof TRANSIT_KEY_TYPES)[number]['value'],
    },
    validators: {
      onChange: createKeySchema,
    },
    onSubmit: async ({ value }) => {
      const cleanName = value.name.trim()
      try {
        await client.createTransitKey(mount, cleanName, value.type)
        toast.success(`Created transit key "${cleanName}" (${value.type})`)
        await onCreated(cleanName)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to create transit key')
      }
    },
  })

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Create Transit Key</DialogTitle>
          <DialogDescription>
            Provisions a new named cryptographic key under{' '}
            <code className="font-mono">{mount}/keys/&lt;name&gt;</code>.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void form.handleSubmit()
          }}
          className="space-y-4"
        >
          <form.Field name="name" validators={{ onChange: createKeySchema.shape.name }}>
            {(field) => {
              const err = field.state.meta.errors[0]
              return (
                <div className="space-y-1.5">
                  <Label htmlFor="transit-new-name">Key Name</Label>
                  <Input
                    id="transit-new-name"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="payments-pii"
                    className="font-mono text-xs"
                    autoFocus
                  />
                  {field.state.meta.isTouched && err ? (
                    <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                  ) : null}
                </div>
              )
            }}
          </form.Field>

          <form.Field name="type" validators={{ onChange: createKeySchema.shape.type }}>
            {(field) => (
              <div className="space-y-1.5">
                <Label htmlFor="transit-new-type">Cipher / Key Type</Label>
                <Select
                  value={field.state.value}
                  onValueChange={(val) => {
                    const matched = TRANSIT_KEY_TYPES.find((t) => t.value === val)
                    if (matched) field.handleChange(matched.value)
                  }}
                >
                  <SelectTrigger id="transit-new-type" className="font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TRANSIT_KEY_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        <div className="flex flex-col">
                          <span className="font-mono text-xs">{t.label}</span>
                          <span className="text-[10px] text-fg-subtle">{t.hint}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </form.Field>

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
              {([isSubmitting, canSubmit]) => (
                <Button type="submit" disabled={!canSubmit || isSubmitting}>
                  {isSubmitting ? 'Creating…' : 'Create Key'}
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
