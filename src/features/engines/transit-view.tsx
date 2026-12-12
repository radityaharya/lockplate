import { useMemo, useState } from 'react'
import { useQuery, useQueryClient, useQueries } from '@tanstack/react-query'
import { KeyRound, Plus } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, PropertyList, Section, EmptyState } from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { TransitKeyInfo } from '@/lib/openbao/schemas'
import { normalizeMountPath } from '@/lib/utils'
import { DecryptPanel, EncryptPanel, RewrapPanel } from './transit/cipher-panels'
import { KeysPane } from './transit/keys-pane'
import { HmacPanel, SignPanel, VerifyPanel } from './transit/signature-panels'
import { CreateKeyForm, isTransitOp, type TransitViewProps } from './transit/transit-shared'
export type { TransitOp, TransitViewProps } from './transit/transit-shared'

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
        <KeysPane
          mount={cleanMount}
          keys={keys}
          filteredKeys={filteredKeys}
          keyFilter={keyFilter}
          onKeyFilterChange={setKeyFilter}
          isLoading={keysQuery.isPending}
          isError={keysQuery.isError}
          error={keysQuery.error}
          onRetry={() => void keysQuery.refetch()}
          infoByName={infoByName}
          hasKeyInfo={hasKeyInfo}
          keyColSpan={keyColSpan}
          effectiveKey={effectiveKey}
          onSelectKey={(name) => onSearchChange({ key: name, op: activeOp })}
          onCreateKey={() => setCreateOpen(true)}
        />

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
