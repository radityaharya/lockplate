import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery, useQueryClient, useQueries } from '@tanstack/react-query'
import { ArrowRight, KeyRound, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Page,
  PageHeader,
  PropertyList,
  Section,
  EmptyState,
  TableShell,
  Table,
  THead,
  Th,
  Tr,
  Td,
} from '@/components/layout/page'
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
type HashAlgorithm = (typeof HASH_ALGORITHMS)[number]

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
    .refine((v) => v.startsWith('vault:v'), 'Ciphertext should begin with “vault:v…”'),
  context: z.string(),
})

const rewrapSchema = z.object({
  ciphertext: z
    .string()
    .trim()
    .min(1, 'Ciphertext is required')
    .refine((v) => v.startsWith('vault:v'), 'Ciphertext should begin with “vault:v…”'),
  context: z.string(),
})

const signSchema = z.object({
  input: z.string().min(1, 'Message is required'),
  hashAlgorithm: z.enum(HASH_ALGORITHMS),
})

const verifySchema = z.object({
  input: z.string().min(1, 'Message is required'),
  signature: z.string().trim().min(1, 'Signature is required'),
  hashAlgorithm: z.enum(HASH_ALGORITHMS),
})

const hmacSchema = z.object({
  input: z.string().min(1, 'Input is required'),
  algorithm: z.enum(HASH_ALGORITHMS),
})

function formatFieldError(err: unknown): string {
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

function isTransitOp(value: unknown): value is TransitOp {
  return (
    value === 'encrypt' ||
    value === 'decrypt' ||
    value === 'sign' ||
    value === 'verify' ||
    value === 'hmac' ||
    value === 'rewrap'
  )
}

function isHashAlgorithm(value: unknown): value is HashAlgorithm {
  return value === 'sha2-256' || value === 'sha2-384' || value === 'sha2-512'
}

function yesNo(value: boolean): string {
  return value ? 'Yes' : 'No'
}

function supportsList(info: TransitKeyInfo): string {
  const parts: string[] = []
  if (info.supports_encryption) parts.push('encryption')
  if (info.supports_decryption) parts.push('decryption')
  if (info.supports_signing) parts.push('signing')
  if (info.supports_derivation) parts.push('derivation')
  return parts.length > 0 ? parts.join(', ') : '—'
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
  const [rotateOpen, setRotateOpen] = useState(false)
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

  // Per-key info powers both the type/version columns and the detail pane.
  // Cache-shared with the detail queries, so selecting a row is instant.
  const keyInfoQueries = useQueries({
    queries: keys.map((name) => baoQueries.transitKey(client, cleanMount, name)),
  })
  const infoByName = useMemo(() => {
    const map = new Map<string, TransitKeyInfo>()
    keys.forEach((name, i) => {
      const data = keyInfoQueries[i]?.data
      if (data) map.set(name, data)
    })
    return map
  }, [keys, keyInfoQueries])

  const hasKeyInfo = infoByName.size > 0
  const keyColSpan = hasKeyInfo ? 3 : 1

  const keyInfo = effectiveKey ? infoByName.get(effectiveKey) : undefined
  const keyInfoQuery = effectiveKey ? keyInfoQueries[keys.indexOf(effectiveKey)] : undefined

  async function handleRotateKey() {
    if (!effectiveKey || rotating) return
    setRotating(true)
    try {
      await client.rotateTransitKey(cleanMount, effectiveKey)
      await queryClient.invalidateQueries({
        queryKey: baoQueryKeys.transitKeys(cleanMount),
      })
      await queryClient.invalidateQueries({
        queryKey: baoQueryKeys.transitKey(cleanMount, effectiveKey),
      })
      toast.success(`Rotated key “${effectiveKey}”`)
      setRotateOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to rotate key')
    } finally {
      setRotating(false)
    }
  }

  function sendToDecrypt(ciphertext: string, context: string) {
    setPrefillCiphertext({ ciphertext, context, nonce: Date.now() })
    onSearchChange({ key: effectiveKey, op: 'decrypt' })
  }

  return (
    <Page>
      <PageHeader
        context={`${cleanMount} /`}
        title="Transit"
        actions={
          createOpen ? null : (
            <Button variant="pill" onClick={() => setCreateOpen(true)}>
              <Plus />
              Create key
            </Button>
          )
        }
      />

      {createOpen ? (
        <div className="mt-6">
          <CreateKeyForm
            mount={cleanMount}
            onCancel={() => setCreateOpen(false)}
            onCreated={async (name) => {
              await queryClient.invalidateQueries({
                queryKey: baoQueryKeys.transitKeys(cleanMount),
              })
              setCreateOpen(false)
              onSearchChange({ key: name, op: activeOp })
            }}
          />
        </div>
      ) : null}

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* Keys. Custom header (not Section) so its title shares a fixed
            32px line box with the selected-key heading — same baseline. */}
        <div className="flex flex-col gap-3">
          <div className="flex h-8 items-center">
            <h2 className="text-base leading-none font-medium text-fg">Keys</h2>
          </div>
          {keys.length >= 8 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-subtle" />
              <Input
                value={keyFilter}
                onChange={(e) => setKeyFilter(e.target.value)}
                placeholder="Filter keys"
                aria-label="Filter keys"
                className="pl-8"
              />
            </div>
          ) : null}

          {keysQuery.isPending ? (
            <TableShell>
              <Table>
                <THead>
                  <Tr>
                    <Th>Key</Th>
                    <Th>Type</Th>
                    <Th className="text-right">Latest</Th>
                  </Tr>
                </THead>
                <tbody>
                  {[0, 1, 2, 3].map((i) => (
                    <Tr key={i}>
                      <Td>
                        <Skeleton className="h-4 w-24" />
                      </Td>
                      <Td>
                        <Skeleton className="h-4 w-20" />
                      </Td>
                      <Td>
                        <Skeleton className="ml-auto h-4 w-6" />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </TableShell>
          ) : keysQuery.isError ? (
            <div className="space-y-2">
              <p className="text-sm text-danger" role="alert">
                {keysQuery.error instanceof OpenBaoError && keysQuery.error.isPermissionDenied
                  ? `Permission denied listing ${cleanMount}/keys. Check this token’s policies.`
                  : keysQuery.error instanceof Error
                    ? keysQuery.error.message
                    : 'Failed to list transit keys'}
              </p>
              <Button variant="secondary" size="sm" onClick={() => void keysQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : keys.length === 0 ? (
            <EmptyState
              icon={<KeyRound />}
              title="No transit keys"
              description="Create a key to encrypt, sign, or compute HMACs with it."
              action={
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus />
                  Create key
                </Button>
              }
            />
          ) : (
            <TableShell>
              <Table>
                <THead>
                  <Tr>
                    <Th>Key</Th>
                    {hasKeyInfo ? (
                      <>
                        <Th>Type</Th>
                        <Th className="text-right">Latest</Th>
                      </>
                    ) : null}
                  </Tr>
                </THead>
                <tbody>
                  {filteredKeys.length === 0 ? (
                    <Tr>
                      <Td colSpan={keyColSpan} className="py-6 text-center text-sm text-fg-subtle">
                        No keys match “{keyFilter.trim()}”
                      </Td>
                    </Tr>
                  ) : (
                    filteredKeys.map((name) => {
                      const info = infoByName.get(name)
                      const active = name === effectiveKey
                      return (
                        <Tr
                          key={name}
                          interactive
                          className={active ? 'bg-surface-hover' : undefined}
                        >
                          <Td>
                            <button
                              type="button"
                              onClick={() => onSearchChange({ key: name, op: activeOp })}
                              aria-current={active ? 'true' : undefined}
                              className={cn(
                                'block w-full cursor-pointer truncate text-left font-mono outline-none focus-visible:text-accent',
                                active ? 'text-fg' : 'text-fg-muted',
                              )}
                            >
                              {name}
                            </button>
                          </Td>
                          {hasKeyInfo ? (
                            <>
                              <Td
                                className={cn('font-mono', active ? 'text-fg' : 'text-fg-subtle')}
                              >
                                {info?.type ?? '—'}
                              </Td>
                              <Td
                                className={cn(
                                  'text-right font-mono tabular-nums',
                                  active ? 'text-fg' : 'text-fg-subtle',
                                )}
                              >
                                {info ? `v${info.latest_version}` : '—'}
                              </Td>
                            </>
                          ) : null}
                        </Tr>
                      )
                    })
                  )}
                </tbody>
              </Table>
            </TableShell>
          )}
        </div>

        {/* Selected key */}
        <div className="min-w-0 space-y-8">
          {!effectiveKey ? (
            keysQuery.isPending ? null : (
              <EmptyState
                icon={<KeyRound />}
                title="Select a key"
                description="Choose a key to see its parameters and run operations with it."
              />
            )
          ) : (
            <>
              <div className="flex flex-col gap-3">
                <div className="flex h-8 items-center justify-between gap-4">
                  <h2 className="min-w-0 truncate text-base leading-none font-medium text-fg">
                    <span className="font-mono">{effectiveKey}</span>
                  </h2>
                  <Button
                    variant="secondary"
                    className="shrink-0"
                    disabled={!keyInfo || rotating}
                    onClick={() => setRotateOpen(true)}
                  >
                    Rotate key
                  </Button>
                </div>
                {keyInfo ? (
                  <PropertyList
                    columns={2}
                    className="sm:[&>*:last-child]:col-span-2"
                    items={[
                      { label: 'Type', value: keyInfo.type, mono: true },
                      {
                        label: 'Latest version',
                        value: `v${keyInfo.latest_version}`,
                        mono: true,
                      },
                      {
                        label: 'Min decryption version',
                        value: `v${keyInfo.min_decryption_version}`,
                        mono: true,
                      },
                      {
                        label: 'Min encryption version',
                        value:
                          keyInfo.min_encryption_version > 0
                            ? `v${keyInfo.min_encryption_version}`
                            : 'Any',
                        mono: true,
                      },
                      { label: 'Exportable', value: yesNo(keyInfo.exportable) },
                      { label: 'Deletion allowed', value: yesNo(keyInfo.deletion_allowed) },
                      { label: 'Supports', value: supportsList(keyInfo) },
                    ]}
                  />
                ) : keyInfoQuery?.isError ? (
                  <div className="space-y-2">
                    <p className="text-sm text-danger" role="alert">
                      {keyInfoQuery.error instanceof Error
                        ? keyInfoQuery.error.message
                        : 'Unable to read key parameters'}
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void keyInfoQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : (
                  <div className="grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5 sm:grid-cols-2">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="space-y-1.5">
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-4 w-28" />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <Section title="Operations">
                <Tabs
                  value={activeOp}
                  onValueChange={(next) => {
                    if (isTransitOp(next)) {
                      onSearchChange({ key: effectiveKey, op: next })
                    }
                  }}
                >
                  <div className="overflow-x-auto">
                    <TabsList>
                      <TabsTrigger value="encrypt">Encrypt</TabsTrigger>
                      <TabsTrigger value="decrypt">Decrypt</TabsTrigger>
                      <TabsTrigger value="sign">Sign</TabsTrigger>
                      <TabsTrigger value="verify">Verify</TabsTrigger>
                      <TabsTrigger value="hmac">HMAC</TabsTrigger>
                      <TabsTrigger value="rewrap">Rewrap</TabsTrigger>
                    </TabsList>
                  </div>

                  <TabsContent value="encrypt">
                    <EncryptPanel
                      key={`enc:${cleanMount}:${effectiveKey}`}
                      mount={cleanMount}
                      keyName={effectiveKey}
                      keyInfo={keyInfo}
                      onSendToDecrypt={sendToDecrypt}
                    />
                  </TabsContent>

                  <TabsContent value="decrypt">
                    <DecryptPanel
                      key={`dec:${cleanMount}:${effectiveKey}:${prefillCiphertext?.nonce ?? 0}`}
                      mount={cleanMount}
                      keyName={effectiveKey}
                      keyInfo={keyInfo}
                      initialCiphertext={prefillCiphertext?.ciphertext ?? ''}
                      initialContext={prefillCiphertext?.context ?? ''}
                    />
                  </TabsContent>

                  <TabsContent value="sign">
                    <SignPanel
                      key={`sign:${cleanMount}:${effectiveKey}`}
                      mount={cleanMount}
                      keyName={effectiveKey}
                      keyInfo={keyInfo}
                    />
                  </TabsContent>

                  <TabsContent value="verify">
                    <VerifyPanel
                      key={`ver:${cleanMount}:${effectiveKey}`}
                      mount={cleanMount}
                      keyName={effectiveKey}
                      keyInfo={keyInfo}
                    />
                  </TabsContent>

                  <TabsContent value="hmac">
                    <HmacPanel
                      key={`hmac:${cleanMount}:${effectiveKey}`}
                      mount={cleanMount}
                      keyName={effectiveKey}
                    />
                  </TabsContent>

                  <TabsContent value="rewrap">
                    <RewrapPanel
                      key={`rew:${cleanMount}:${effectiveKey}`}
                      mount={cleanMount}
                      keyName={effectiveKey}
                      onSendToDecrypt={sendToDecrypt}
                    />
                  </TabsContent>
                </Tabs>
              </Section>
            </>
          )}
        </div>
      </div>

      <AlertDialog open={rotateOpen} onOpenChange={setRotateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rotate this key?</AlertDialogTitle>
            <AlertDialogDescription>
              This creates a new latest version of{' '}
              <span className="font-mono text-fg">{effectiveKey}</span>. Ciphertext encrypted with
              older versions stays decryptable unless the minimum decryption version is raised.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setRotateOpen(false)} disabled={rotating}>
              Cancel
            </Button>
            <Button onClick={() => void handleRotateKey()} disabled={rotating}>
              {rotating ? 'Rotating…' : 'Rotate key'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  )
}

/* ------------------------------------------------------------------ forms */

function FieldError({ message }: { message: string }) {
  return <p className="text-xs text-danger">{message}</p>
}

function OpError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p className="text-sm text-danger" role="alert">
      {message}
    </p>
  )
}

function UnsupportedNote({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-warning">{children}</p>
}

function HashSelect({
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

function ResultBlock({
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

function CreateKeyForm({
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

function SignPanel({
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

function VerifyPanel({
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

function HmacPanel({ mount, keyName }: { mount: string; keyName: string }) {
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

function RewrapPanel({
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
