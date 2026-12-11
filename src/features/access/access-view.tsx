import { Fragment, useEffect, useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Layers,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  SearchX,
  ShieldCheck,
  Trash2,
  User,
  Users,
} from 'lucide-react'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import {
  Page,
  PageHeader,
  PageTabsList,
  PageTabsPanel,
  PageTabsTrigger,
  PropertyList,
  RowActions,
  Section,
  Table,
  TableShell,
  Td,
  Th,
  THead,
  Tr,
  EmptyState,
} from '@/components/layout/page'
import { clearAuthSession, useOpenBaoClient, useTokenLease } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import { cn, copyToClipboard, formatDuration, formatFormError } from '@/lib/utils'

export type AccessTab = 'token' | 'policies' | 'capabilities' | 'identities' | 'auth' | 'mounts'

export interface AccessViewProps {
  activeTab: AccessTab
  selectedPolicy?: string
  onTabChange: (tab: AccessTab) => void
  onSelectPolicy: (policy?: string) => void
  onInspectPolicy?: (policy: string) => void
}

const TABS: Array<{ value: AccessTab; label: string }> = [
  { value: 'token', label: 'Token' },
  { value: 'policies', label: 'Policies' },
  { value: 'capabilities', label: 'Capabilities' },
  { value: 'identities', label: 'Identities' },
  { value: 'auth', label: 'Auth methods' },
  { value: 'mounts', label: 'Mounts' },
]

const PROTECTED_POLICIES = new Set(['root', 'default'])

/** A filter input is chrome until a list is long enough to need one. */
const FILTER_MIN_ROWS = 8

const HCL_TEMPLATE = `path "secret/metadata/*" {
  capabilities = ["list", "read"]
}

path "secret/data/payments-api/development" {
  capabilities = ["create", "read", "update", "patch", "delete"]
}
`

const capabilityPathSchema = z.object({
  path: z
    .string()
    .trim()
    .refine((val) => val.replace(/^\/+/, '').length > 0, 'Enter an OpenBao path'),
})

const policyFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Policy name is required')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dots, underscores, or hyphens'),
  policy: z.string().trim().min(1, 'HCL policy body is required'),
})

function isAccessTab(value: unknown): value is AccessTab {
  return TABS.some((tab) => tab.value === value)
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof OpenBaoError) return err.errors[0] ?? fallback
  if (err instanceof Error) return err.message
  return fallback
}

function isDenied(err: unknown): boolean {
  return err instanceof OpenBaoError && err.isPermissionDenied
}

function countPolicyRules(hcl: string): number {
  return hcl.split('\n').filter((line) => /^\s*path\s+"/.test(line)).length
}

/** Unambiguous ISO date, e.g. `2026-12-11` (never `12/11/2026`). */
function isoDateLabel(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Compact relative label that never falls back to a locale date. */
function relativeAgoLabel(date: Date): string {
  const elapsedSec = Math.round((Date.now() - date.getTime()) / 1000)
  const future = elapsedSec < 0
  const absSec = Math.abs(elapsedSec)
  if (absSec < 5) return 'just now'
  const wrap = (label: string) => (future ? `in ${label}` : `${label} ago`)
  if (absSec < 60) return wrap(`${absSec}s`)
  const absMin = Math.floor(absSec / 60)
  if (absMin < 60) return wrap(`${absMin}m`)
  const absHours = Math.floor(absMin / 60)
  if (absHours < 24) return wrap(`${absHours}h`)
  const absDays = Math.floor(absHours / 24)
  if (absDays < 30) return wrap(`${absDays}d`)
  if (absDays < 365) return wrap(`${Math.floor(absDays / 30)}mo`)
  return wrap(`${Math.floor(absDays / 365)}y`)
}

function mountVersionLabel(entry: {
  type: string
  optionsVersion: string
  runningPluginVersion: string
  pluginVersion: string
}): string {
  if (entry.type === 'kv' && entry.optionsVersion) return `KV v${entry.optionsVersion}`
  return entry.runningPluginVersion || entry.pluginVersion || '—'
}

export function AccessView({
  activeTab,
  selectedPolicy,
  onTabChange,
  onSelectPolicy,
  onInspectPolicy,
}: AccessViewProps) {
  const [policyCreateAction, setPolicyCreateAction] = useState<{
    disabled: boolean
    onCreate: () => void
  } | null>(null)

  return (
    <Page>
      <PageHeader
        title="Access control"
        actions={
          activeTab === 'policies' && policyCreateAction ? (
            <Button disabled={policyCreateAction.disabled} onClick={policyCreateAction.onCreate}>
              <Plus className="size-3.5" />
              New policy
            </Button>
          ) : undefined
        }
      />
      <Tabs
        value={activeTab}
        onValueChange={(next) => {
          if (isAccessTab(next)) onTabChange(next)
        }}
      >
        <PageTabsList className="overflow-x-auto">
          {TABS.map((tab) => (
            <PageTabsTrigger key={tab.value} value={tab.value} className="shrink-0">
              {tab.label}
            </PageTabsTrigger>
          ))}
        </PageTabsList>

        <PageTabsPanel value="token" keepMounted>
          <TokenTab
            onInspectPolicy={(policy) => {
              if (onInspectPolicy) onInspectPolicy(policy)
              else {
                onSelectPolicy(policy)
                onTabChange('policies')
              }
            }}
          />
        </PageTabsPanel>

        <PageTabsPanel value="policies" keepMounted>
          <PoliciesTab
            selectedPolicy={selectedPolicy}
            onSelectPolicy={onSelectPolicy}
            onRegisterCreateAction={setPolicyCreateAction}
            onTestCapabilities={() => onTabChange('capabilities')}
          />
        </PageTabsPanel>

        <PageTabsPanel value="capabilities" keepMounted>
          <CapabilitiesTab />
        </PageTabsPanel>

        <PageTabsPanel value="identities" keepMounted>
          <IdentitiesTab />
        </PageTabsPanel>

        <PageTabsPanel value="auth" keepMounted>
          <AuthMethodsTab />
        </PageTabsPanel>

        <PageTabsPanel value="mounts" keepMounted>
          <MountsTab />
        </PageTabsPanel>
      </Tabs>
    </Page>
  )
}

/* ------------------------------------------------------------------ shared */

function FilterInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
}) {
  return (
    <div className="relative w-full sm:w-64">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-8 pl-8"
      />
    </div>
  )
}

function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <TableShell>
      <div className="flex h-9 items-center gap-6 border-b border-hairline bg-surface-elevated px-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-3 w-20" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex h-10 items-center gap-6 border-t border-hairline px-3">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-3.5 w-14" />
          <Skeleton className="h-3.5 w-24" />
        </div>
      ))}
    </TableShell>
  )
}

function DeniedState({
  title,
  description,
  action,
}: {
  title: string
  description: React.ReactNode
  action?: React.ReactNode
}) {
  return <EmptyState icon={<Lock />} title={title} description={description} action={action} />
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-row px-4 py-3">
      <p className="text-sm text-danger">{message}</p>
      <Button variant="ghost" size="sm" onClick={onRetry}>
        <RefreshCw className="size-3.5" />
        Retry
      </Button>
    </div>
  )
}

function ScrollableTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <TableShell className="min-w-144">{children}</TableShell>
    </div>
  )
}

async function copyText(text: string, done?: () => void) {
  const ok = await copyToClipboard(text)
  if (!ok) {
    toast.error('Clipboard access denied by browser')
    return
  }
  done?.()
}

/* ------------------------------------------------------------------- Token */

function TokenTab({ onInspectPolicy }: { onInspectPolicy: (policy: string) => void }) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const { tokenInfo, isLoading, remainingSeconds, isRenewing, renewNow } = useTokenLease({
    tick: true,
  })
  const [copied, setCopied] = useState(false)
  const [revokeOpen, setRevokeOpen] = useState(false)
  const [revoking, setRevoking] = useState(false)

  async function handleRevoke() {
    setRevoking(true)
    try {
      await client.revokeSelf()
      setRevokeOpen(false)
      clearAuthSession(queryClient)
      window.location.assign('/login')
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to revoke token'))
    } finally {
      setRevoking(false)
    }
  }

  if (!tokenInfo && isLoading) {
    return (
      <div className="rounded-lg border border-hairline px-4 py-3.5">
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-28" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (!tokenInfo) {
    return (
      <DeniedState
        title="Token details unavailable"
        description={
          <>
            This token cannot read <span className="font-mono">auth/token/lookup-self</span>. Sign
            in with a token that can, or check capabilities for that path.
          </>
        }
      />
    )
  }

  const createdDate = tokenInfo.creation_time > 0 ? new Date(tokenInfo.creation_time * 1000) : null
  const createdIso = createdDate ? createdDate.toISOString() : null
  const createdLabel = createdDate
    ? `${isoDateLabel(createdDate)} · ${relativeAgoLabel(createdDate)}`
    : '—'
  const ttlIsWords = remainingSeconds === null && !(tokenInfo.ttl > 0)
  const ttlLabel =
    remainingSeconds !== null
      ? formatDuration(remainingSeconds)
      : tokenInfo.ttl > 0
        ? formatDuration(tokenInfo.ttl)
        : 'No expiry'
  const expiresDate = tokenInfo.expire_time ? new Date(tokenInfo.expire_time) : null
  const metaEntries = Object.entries(tokenInfo.meta ?? {})
  const policiesLabel = tokenInfo.policies.length > 0 ? tokenInfo.policies.join(', ') : '—'

  return (
    <div className="flex flex-col gap-6">
      <PropertyList
        columns={3}
        items={[
          { label: 'Display name', value: tokenInfo.display_name || 'token' },
          {
            label: 'Accessor',
            mono: true,
            value: tokenInfo.accessor ? (
              <span className="inline-flex max-w-full items-center gap-1">
                <span className="truncate">{tokenInfo.accessor}</span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="size-6 shrink-0"
                  aria-label="Copy accessor"
                  onClick={() =>
                    void copyText(tokenInfo.accessor, () => {
                      setCopied(true)
                      window.setTimeout(() => setCopied(false), 1600)
                    })
                  }
                >
                  {copied ? (
                    <Check className="size-3.5 text-success" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                </Button>
              </span>
            ) : (
              '—'
            ),
          },
          {
            label: 'Policies',
            mono: true,
            value:
              tokenInfo.policies.length > 0 ? (
                <span title={policiesLabel} className="flex flex-wrap gap-x-2">
                  {tokenInfo.policies.map((policy) => (
                    <button
                      key={policy}
                      type="button"
                      onClick={() => onInspectPolicy(policy)}
                      className="cursor-pointer text-fg hover:text-accent hover:underline"
                    >
                      {policy}
                    </button>
                  ))}
                </span>
              ) : (
                '—'
              ),
          },
          {
            label: 'Created',
            value: <span title={createdIso ?? undefined}>{createdLabel}</span>,
          },
          { label: 'TTL remaining', value: ttlLabel, mono: !ttlIsWords },
          { label: 'Renewable', value: tokenInfo.renewable ? 'Yes' : 'No' },
          {
            label: 'Uses',
            mono: tokenInfo.num_uses !== 0,
            value: tokenInfo.num_uses === 0 ? 'Unlimited' : String(tokenInfo.num_uses),
          },
          { label: 'Entity ID', mono: true, value: tokenInfo.entity_id || '—' },
          { label: 'Auth path', mono: true, value: tokenInfo.path || '—' },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        {tokenInfo.renewable ? (
          <Button variant="secondary" disabled={isRenewing} onClick={() => void renewNow()}>
            <RefreshCw className={cn('size-3.5', isRenewing && 'animate-spin')} />
            {isRenewing ? 'Renewing…' : 'Renew'}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          className="-ml-3 text-danger hover:bg-danger/10 hover:text-danger"
          onClick={() => setRevokeOpen(true)}
        >
          Revoke this token
        </Button>
        {expiresDate ? (
          <span className="text-xs text-fg-subtle" title={expiresDate.toISOString()}>
            Expires {isoDateLabel(expiresDate)} · {relativeAgoLabel(expiresDate)}
          </span>
        ) : null}
      </div>

      {metaEntries.length > 0 ? (
        <Section title="Token metadata">
          <div className="divide-y divide-hairline rounded-lg border border-hairline bg-row">
            {metaEntries.map(([key, val]) => (
              <div key={key} className="flex h-9 items-center justify-between gap-4 px-3">
                <span className="font-mono text-sm text-fg-muted">{key}</span>
                <span className="truncate font-mono text-sm text-fg">{val}</span>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      <AlertDialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke this token?</AlertDialogTitle>
            <AlertDialogDescription>
              This revokes <span className="font-mono text-fg">{tokenInfo.display_name}</span> and
              anything issued from it, and signs you out. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setRevokeOpen(false)} disabled={revoking}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void handleRevoke()} disabled={revoking}>
              {revoking ? 'Revoking…' : 'Revoke token'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/* -------------------------------------------------------------- Capabilities */

interface CapabilityCheck {
  path: string
  capabilities: string[]
}

function CapabilitiesTab() {
  const client = useOpenBaoClient()
  const [history, setHistory] = useState<CapabilityCheck[]>([])
  const [evalError, setEvalError] = useState<string | null>(null)
  const [evaluating, setEvaluating] = useState(false)
  const [copiedPath, setCopiedPath] = useState<string | null>(null)

  const form = useForm({
    defaultValues: { path: '' },
    validators: { onChange: capabilityPathSchema },
    onSubmit: async ({ value }) => {
      const path = value.path.trim().replace(/^\/+/, '')
      if (!path) return
      setEvaluating(true)
      setEvalError(null)
      try {
        const caps = await client.capabilitiesSelf([path])
        const entry = { path, capabilities: caps[path] ?? ['deny'] }
        setHistory((prev) => [entry, ...prev.filter((item) => item.path !== path)].slice(0, 20))
      } catch (err) {
        setEvalError(errorMessage(err, 'Failed to check capabilities'))
      } finally {
        setEvaluating(false)
      }
    },
  })

  return (
    <div className="flex flex-col gap-8">
      <form
        className="w-full"
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
      >
        <form.Field name="path" validators={{ onChange: capabilityPathSchema.shape.path }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="capability-path">Path</Label>
                <div className="flex gap-2">
                  <Input
                    id="capability-path"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="secret/data/payments-api/development"
                    className="flex-1 font-mono"
                    autoFocus
                  />
                  <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
                    {([isSubmitting, canSubmit]) => (
                      <Button type="submit" disabled={!canSubmit || isSubmitting || evaluating}>
                        {isSubmitting || evaluating ? 'Checking…' : 'Check'}
                      </Button>
                    )}
                  </form.Subscribe>
                </div>
                {field.state.meta.isTouched && err ? (
                  <p className="text-xs text-danger">{formatFormError(err)}</p>
                ) : null}
              </div>
            )
          }}
        </form.Field>
        {evalError ? <p className="mt-2 text-sm text-danger">{evalError}</p> : null}
      </form>

      <Section title="Checked this session">
        {history.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck />}
            title="No paths checked yet"
            description="Enter a path above to see what this token can do there."
          />
        ) : (
          <ScrollableTable>
            <Table>
              <THead>
                <Tr>
                  <Th>Path</Th>
                  <Th>Capabilities</Th>
                  <Th className="w-16" aria-label="Row actions" />
                </Tr>
              </THead>
              <tbody>
                {history.map((row) => (
                  <Tr key={row.path}>
                    <Td className="font-mono">{row.path}</Td>
                    <Td>
                      <span className="font-mono text-sm">
                        {row.capabilities.map((cap, i) => (
                          <span key={`${cap}-${i}`}>
                            {i > 0 ? <span className="text-fg-subtle">, </span> : null}
                            <span
                              className={cn(
                                cap === 'deny' && 'font-medium text-danger',
                                cap === 'sudo' && 'text-warning',
                                cap !== 'deny' && cap !== 'sudo' && 'text-fg',
                              )}
                            >
                              {cap}
                            </span>
                          </span>
                        ))}
                      </span>
                    </Td>
                    <Td>
                      <RowActions>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Copy ${row.path}`}
                          onClick={() =>
                            void copyText(row.path, () => {
                              setCopiedPath(row.path)
                              window.setTimeout(() => setCopiedPath(null), 1600)
                            })
                          }
                        >
                          {copiedPath === row.path ? (
                            <Check className="size-3.5 text-success" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                        </Button>
                      </RowActions>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </ScrollableTable>
        )}
      </Section>
    </div>
  )
}

/* ----------------------------------------------------------------- Policies */

const CREATE_PROBE_PATH = 'sys/policies/acl/new-policy'

function hasWriteCap(caps: string[] | undefined): boolean {
  if (!caps) return false
  return caps.some((cap) => ['create', 'update', 'sudo', 'root'].includes(cap))
}

function hasDeleteCap(caps: string[] | undefined): boolean {
  if (!caps) return false
  return caps.some((cap) => ['delete', 'sudo', 'root'].includes(cap))
}

function PoliciesTab({
  selectedPolicy,
  onSelectPolicy,
  onRegisterCreateAction,
  onTestCapabilities,
}: {
  selectedPolicy?: string
  onSelectPolicy: (policy?: string) => void
  /** Registers the page-header "New policy" action (lives in AccessView's PageHeader). */
  onRegisterCreateAction?: (action: { disabled: boolean; onCreate: () => void } | null) => void
  onTestCapabilities: () => void
}) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState('')
  const [creating, setCreating] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const policiesQuery = useQuery({
    ...baoQueries.policies(client),
    placeholderData: keepPreviousData,
  })

  const policies = useMemo(() => {
    const list = policiesQuery.data ?? []
    return [...list].sort((a, b) => {
      if (a === 'root') return -1
      if (b === 'root') return 1
      if (a === 'default') return -1
      if (b === 'default') return 1
      return a.localeCompare(b)
    })
  }, [policiesQuery.data])

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return policies
    return policies.filter((name) => name.toLowerCase().includes(q))
  }, [policies, filter])

  const detailQueries = useQueries({
    queries: policies.map((name) => ({
      ...baoQueries.policy(client, name),
      enabled: name !== 'root',
    })),
  })

  const ruleCounts = useMemo(() => {
    const map = new Map<string, number | null>()
    policies.forEach((name, i) => {
      if (name === 'root') {
        map.set(name, null)
        return
      }
      const hcl = detailQueries[i]?.data?.policy
      map.set(name, typeof hcl === 'string' ? countPolicyRules(hcl) : null)
    })
    return map
  }, [policies, detailQueries])

  const capPaths = useMemo(
    () => [...policies.map((name) => `sys/policies/acl/${name}`), CREATE_PROBE_PATH],
    [policies],
  )
  const capsQuery = useQuery({
    ...baoQueries.capabilities(client, capPaths),
    enabled: policies.length > 0,
    placeholderData: keepPreviousData,
  })
  const capsFor = (name: string) => capsQuery.data?.[`sys/policies/acl/${name}`]
  const canCreate = hasWriteCap(capsQuery.data?.[CREATE_PROBE_PATH])

  async function handleDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await client.deletePolicy(deleteTarget)
      toast.success(`Deleted policy ${deleteTarget}`)
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policies() })
      queryClient.removeQueries({ queryKey: baoQueryKeys.policy(deleteTarget) })
      if (selectedPolicy === deleteTarget) onSelectPolicy(undefined)
      setDeleteTarget(null)
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to delete policy'))
    } finally {
      setDeleting(false)
    }
  }

  const showFilter = policies.length >= FILTER_MIN_ROWS

  useEffect(() => {
    onRegisterCreateAction?.({
      disabled: !canCreate || creating,
      onCreate: () => setCreating(true),
    })
  }, [canCreate, creating, onRegisterCreateAction])

  if (policiesQuery.isPending) {
    return <TableSkeleton />
  }

  if (policiesQuery.isError && isDenied(policiesQuery.error)) {
    return (
      <DeniedState
        title="No permission to list policies"
        description={
          <>
            This token cannot list <span className="font-mono">sys/policies/acl</span>. Check what
            this token can do on that path.
          </>
        }
        action={
          <Button variant="secondary" size="sm" onClick={onTestCapabilities}>
            Check capabilities
          </Button>
        }
      />
    )
  }

  if (policiesQuery.isError) {
    return (
      <ErrorState
        message={errorMessage(policiesQuery.error, 'Failed to load policies')}
        onRetry={() => void policiesQuery.refetch()}
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {showFilter ? (
        <FilterInput
          value={filter}
          onChange={setFilter}
          placeholder="Filter policies"
          label="Filter policies"
        />
      ) : null}

      {creating ? (
        <PolicyCreateForm
          onCancel={() => setCreating(false)}
          onCreated={async (name) => {
            setCreating(false)
            await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policies() })
            onSelectPolicy(name)
          }}
        />
      ) : null}

      {policies.length === 0 ? (
        <EmptyState
          icon={<ScrollText />}
          title="No policies"
          description="Policies returned by sys/policies/acl will appear here."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title="No matching policies"
          description={`Nothing matches “${filter.trim()}”.`}
        />
      ) : (
        <div className="overflow-x-auto">
          <TableShell>
            <Table>
              <THead>
                <Tr>
                  <Th>Policy</Th>
                  <Th className="w-36">Paths</Th>
                  <Th className="w-24" aria-label="Row actions" />
                </Tr>
              </THead>
              <tbody>
                {filtered.map((name) => {
                  const detail = detailQueries[policies.indexOf(name)]
                  const expanded = selectedPolicy === name
                  const rules = ruleCounts.get(name)
                  const protectedPolicy = PROTECTED_POLICIES.has(name)
                  return (
                    <PolicyRowFragment
                      key={name}
                      name={name}
                      expanded={expanded}
                      rules={rules}
                      protectedPolicy={protectedPolicy}
                      canEdit={hasWriteCap(capsFor(name))}
                      canDelete={!protectedPolicy && hasDeleteCap(capsFor(name))}
                      detailPolicy={detail?.data?.policy}
                      detailPending={Boolean(detail?.isPending)}
                      detailError={detail?.error ?? null}
                      capsLoaded={!capsQuery.isPending}
                      onToggle={() => onSelectPolicy(expanded ? undefined : name)}
                      onDelete={() => setDeleteTarget(name)}
                    />
                  )
                })}
              </tbody>
            </Table>
          </TableShell>
        </div>
      )}

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete policy?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently delete <span className="font-mono text-fg">{deleteTarget}</span>. Tokens
              using it lose the access it grants. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete policy'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function PolicyRowFragment({
  name,
  expanded,
  rules,
  protectedPolicy,
  canEdit,
  canDelete,
  detailPolicy,
  detailPending,
  detailError,
  capsLoaded,
  onToggle,
  onDelete,
}: {
  name: string
  expanded: boolean
  rules: number | null | undefined
  protectedPolicy: boolean
  canEdit: boolean
  canDelete: boolean
  detailPolicy?: string
  detailPending: boolean
  detailError: unknown
  capsLoaded: boolean
  onToggle: () => void
  onDelete: () => void
}) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  function startEdit() {
    setDraft(detailPolicy ?? '')
    setSaveError(null)
    setEditing(true)
  }

  async function save() {
    if (!draft.trim()) {
      setSaveError('HCL policy body is required')
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await client.writePolicy(name, draft)
      toast.success(`Saved policy ${name}`)
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policies() })
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policy(name) })
      setEditing(false)
    } catch (err) {
      setSaveError(errorMessage(err, 'Failed to save policy'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Tr interactive onClick={onToggle}>
        <Td>
          <span className="flex min-w-0 items-center gap-1.5">
            {expanded ? (
              <ChevronDown className="size-4 shrink-0 text-fg-subtle" />
            ) : (
              <ChevronRight className="size-4 shrink-0 text-fg-subtle" />
            )}
            <span className="truncate font-mono">{name}</span>
            {protectedPolicy ? <Badge variant="secondary">built-in</Badge> : null}
          </span>
        </Td>
        <Td>
          {name === 'root' ? (
            <span className="text-fg-muted">all paths</span>
          ) : rules === null || rules === undefined ? (
            <span className="text-fg-subtle">—</span>
          ) : (
            <span className="whitespace-nowrap">
              <span className="font-mono tabular-nums">{rules}</span>{' '}
              <span className="text-fg-muted">{rules === 1 ? 'path' : 'paths'}</span>
            </span>
          )}
        </Td>
        <Td>
          <RowActions>
            {canEdit && name !== 'root' && detailPolicy !== undefined ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Edit ${name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onToggle()
                  window.setTimeout(startEdit, 0)
                }}
              >
                <Pencil className="size-3.5" />
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete()
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            ) : null}
          </RowActions>
        </Td>
      </Tr>
      {expanded ? (
        <Tr>
          <Td colSpan={3} className="py-3">
            {name === 'root' ? (
              <p className="max-w-2xl text-sm text-fg-muted">
                The root policy is built into OpenBao. It grants unrestricted access and cannot be
                edited or deleted.
              </p>
            ) : editing ? (
              <div className="flex max-w-3xl flex-col gap-2">
                <Textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={12}
                  className="font-mono text-sm"
                  aria-label={`Edit ${name} policy`}
                  autoFocus
                />
                {saveError ? <p className="text-xs text-danger">{saveError}</p> : null}
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void save()} disabled={saving || !draft.trim()}>
                    {saving ? 'Saving…' : 'Save'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : detailPending ? (
              <Skeleton className="h-40 w-full max-w-3xl" />
            ) : detailError ? (
              <p className="text-sm text-danger">
                {isDenied(detailError)
                  ? `This token cannot read sys/policies/acl/${name}.`
                  : errorMessage(detailError, 'Failed to load policy')}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-fg-subtle">sys/policies/acl/{name}</span>
                  <div className="flex gap-2">
                    {canEdit ? (
                      <Button size="sm" variant="secondary" onClick={startEdit}>
                        <Pencil className="size-3.5" />
                        Edit
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger hover:bg-danger/10 hover:text-danger"
                        onClick={onDelete}
                      >
                        <Trash2 className="size-3.5" />
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </div>
                <CodeBlock
                  value={detailPolicy || '# Empty policy'}
                  label={`${name}.hcl`}
                  maxHeightClass="max-h-96"
                />
                {capsLoaded && !canEdit ? (
                  <p className="text-xs text-fg-subtle">
                    This token cannot update this policy, so it is read-only.
                  </p>
                ) : null}
              </div>
            )}
          </Td>
        </Tr>
      ) : null}
    </>
  )
}

function PolicyCreateForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void
  onCreated: (name: string) => Promise<void>
}) {
  const client = useOpenBaoClient()
  const form = useForm({
    defaultValues: { name: '', policy: HCL_TEMPLATE },
    validators: { onChange: policyFormSchema },
    onSubmit: async ({ value }) => {
      const name = value.name.trim()
      if (name === 'root') {
        toast.error('The root policy cannot be modified')
        return
      }
      try {
        await client.writePolicy(name, value.policy)
        toast.success(`Created policy ${name}`)
        await onCreated(name)
      } catch (err) {
        toast.error(errorMessage(err, 'Failed to create policy'))
      }
    },
  })

  return (
    <form
      className="flex max-w-3xl flex-col gap-3 rounded-lg border border-hairline bg-row p-4"
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
    >
      <form.Field name="name" validators={{ onChange: policyFormSchema.shape.name }}>
        {(field) => {
          const err = field.state.meta.errors[0]
          return (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-policy-name">Name</Label>
              <Input
                id="new-policy-name"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="payments-readonly"
                className="max-w-sm font-mono"
                autoFocus
              />
              {field.state.meta.isTouched && err ? (
                <p className="text-xs text-danger">{formatFormError(err)}</p>
              ) : null}
            </div>
          )
        }}
      </form.Field>
      <form.Field name="policy" validators={{ onChange: policyFormSchema.shape.policy }}>
        {(field) => {
          const err = field.state.meta.errors[0]
          return (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-policy-hcl">HCL</Label>
              <Textarea
                id="new-policy-hcl"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                rows={10}
                className="font-mono text-sm"
              />
              {field.state.meta.isTouched && err ? (
                <p className="text-xs text-danger">{formatFormError(err)}</p>
              ) : null}
            </div>
          )
        }}
      </form.Field>
      <div className="flex gap-2">
        <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
          {([isSubmitting, canSubmit]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create policy'}
            </Button>
          )}
        </form.Subscribe>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/* --------------------------------------------------------------- Identities */

function IdentitiesTab() {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const entitiesQuery = useQuery({
    ...baoQueries.identityEntities(client),
    placeholderData: keepPreviousData,
  })
  const groupsQuery = useQuery({
    ...baoQueries.identityGroups(client),
    placeholderData: keepPreviousData,
  })

  const entities = entitiesQuery.data ?? []
  const entityDetails = useQueries({
    queries: entities.map((entity) => baoQueries.identityEntity(client, entity.id)),
  })

  const [expandedEntity, setExpandedEntity] = useState<string | null>(null)
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null)
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [groupError, setGroupError] = useState<string | null>(null)
  const [creatingGroupSubmit, setCreatingGroupSubmit] = useState(false)
  const groups = groupsQuery.data ?? []
  const groupDetailQuery = useQuery({
    ...baoQueries.identityGroup(client, expandedGroup ?? ''),
    enabled: Boolean(expandedGroup),
  })

  const groupCapsQuery = useQuery({
    ...baoQueries.capabilities(client, ['identity/group']),
    placeholderData: keepPreviousData,
  })
  const canCreateGroup = hasWriteCap(groupCapsQuery.data?.['identity/group'])

  const showEntityPolicies =
    entityDetails.some((q) => q.isPending) ||
    entityDetails.some((q) => (q.data?.policies.length ?? 0) > 0)
  const showEntityStatus =
    entityDetails.some((q) => q.isPending) || entityDetails.some((q) => q.data?.disabled)
  const entityColSpan = 1 + (showEntityPolicies ? 1 : 0) + 1 + (showEntityStatus ? 1 : 0)

  const showGroupType = groups.some((group) => Boolean(group.type))
  const showGroupAlias = groups.some((group) => Boolean(group.aliasName))
  const showGroupMembers = groups.some(
    (group) => group.memberEntityIds.length + group.memberGroupIds.length > 0,
  )
  const groupColSpan =
    1 + (showGroupType ? 1 : 0) + (showGroupAlias ? 1 : 0) + (showGroupMembers ? 1 : 0)

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault()
    const name = groupName.trim()
    if (!name || creatingGroupSubmit) return
    setCreatingGroupSubmit(true)
    setGroupError(null)
    try {
      await client.createIdentityGroup(name)
      toast.success(`Created group ${name}`)
      setCreatingGroup(false)
      setGroupName('')
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.identityGroups() })
    } catch (err) {
      setGroupError(errorMessage(err, 'Failed to create group'))
    } finally {
      setCreatingGroupSubmit(false)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <Section
        title={
          <>
            Entities{' '}
            {!entitiesQuery.isPending && entitiesQuery.isSuccess ? (
              <span className="text-fg-subtle">({entities.length})</span>
            ) : null}
          </>
        }
      >
        {entitiesQuery.isPending ? (
          <TableSkeleton />
        ) : entitiesQuery.isError && isDenied(entitiesQuery.error) ? (
          <DeniedState
            title="No permission to list entities"
            description={
              <>
                This token cannot list <span className="font-mono">identity/entity/id</span>.
              </>
            }
          />
        ) : entitiesQuery.isError ? (
          <ErrorState
            message={errorMessage(entitiesQuery.error, 'Failed to load entities')}
            onRetry={() => void entitiesQuery.refetch()}
          />
        ) : entities.length === 0 ? (
          <EmptyState
            icon={<User />}
            title="No entities"
            description="Identity entities returned by identity/entity will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <TableShell>
              <Table>
                <THead>
                  <Tr>
                    <Th>Entity</Th>
                    {showEntityPolicies ? <Th>Policies</Th> : null}
                    <Th className="w-24">Aliases</Th>
                    {showEntityStatus ? <Th className="w-28">Status</Th> : null}
                  </Tr>
                </THead>
                <tbody>
                  {entities.map((entity, i) => {
                    const detail = entityDetails[i]?.data
                    const expanded = expandedEntity === entity.id
                    return (
                      <Fragment key={entity.id}>
                        <Tr
                          interactive
                          onClick={() => setExpandedEntity(expanded ? null : entity.id)}
                        >
                          <Td>
                            <span className="flex min-w-0 items-center gap-1.5">
                              {expanded ? (
                                <ChevronDown className="size-4 shrink-0 text-fg-subtle" />
                              ) : (
                                <ChevronRight className="size-4 shrink-0 text-fg-subtle" />
                              )}
                              <span className="truncate font-mono">{entity.name}</span>
                            </span>
                          </Td>
                          {showEntityPolicies ? (
                            <Td className="font-mono text-fg-muted">
                              {detail ? (
                                detail.policies.length > 0 ? (
                                  detail.policies.join(', ')
                                ) : (
                                  '—'
                                )
                              ) : (
                                <Skeleton className="h-3.5 w-16" />
                              )}
                            </Td>
                          ) : null}
                          <Td className="font-mono tabular-nums">{entity.aliases.length}</Td>
                          {showEntityStatus ? (
                            <Td>
                              {detail?.disabled ? (
                                <Badge variant="danger">disabled</Badge>
                              ) : detail ? (
                                <span className="text-fg-subtle">—</span>
                              ) : (
                                <Skeleton className="h-3.5 w-10" />
                              )}
                            </Td>
                          ) : null}
                        </Tr>
                        {expanded && detail ? (
                          <Tr key={`${entity.id}-detail`}>
                            <Td colSpan={entityColSpan} className="py-3">
                              <div className="flex flex-col gap-2">
                                <p
                                  className="truncate font-mono text-xs text-fg-subtle"
                                  title={detail.id}
                                >
                                  {detail.id}
                                </p>
                                {detail.aliases.length > 0 ? (
                                  <ul className="flex flex-col gap-1">
                                    {detail.aliases.map((alias) => (
                                      <li
                                        key={alias.id || alias.name}
                                        className="truncate font-mono text-sm text-fg-muted"
                                      >
                                        {alias.name}
                                        {alias.mountPath ? (
                                          <span className="text-fg-subtle">
                                            {' '}
                                            · {alias.mountPath}
                                          </span>
                                        ) : null}
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className="text-sm text-fg-subtle">No aliases.</p>
                                )}
                                {Object.keys(detail.metadata).length > 0 ? (
                                  <p className="truncate text-sm text-fg-muted">
                                    {Object.entries(detail.metadata)
                                      .map(([k, v]) => `${k}=${v}`)
                                      .join(' · ')}
                                  </p>
                                ) : null}
                              </div>
                            </Td>
                          </Tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </Table>
            </TableShell>
          </div>
        )}
      </Section>

      <Section
        title={
          <>
            Groups{' '}
            {!groupsQuery.isPending && groupsQuery.isSuccess ? (
              <span className="text-fg-subtle">({groups.length})</span>
            ) : null}
          </>
        }
        actions={
          canCreateGroup && !creatingGroup ? (
            <Button size="sm" onClick={() => setCreatingGroup(true)}>
              <Plus className="size-3.5" />
              New group
            </Button>
          ) : undefined
        }
      >
        {creatingGroup ? (
          <form onSubmit={(e) => void handleCreateGroup(e)} className="max-w-md space-y-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-group-name">Group name</Label>
              <Input
                id="new-group-name"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="payments-maintainers"
                className="font-mono"
                autoFocus
              />
            </div>
            {groupError ? (
              <p className="text-sm text-danger" role="alert">
                {groupError}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button type="submit" disabled={!groupName.trim() || creatingGroupSubmit}>
                {creatingGroupSubmit ? 'Creating…' : 'Create group'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={creatingGroupSubmit}
                onClick={() => {
                  setCreatingGroup(false)
                  setGroupName('')
                  setGroupError(null)
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : groupsQuery.isPending ? (
          <TableSkeleton rows={3} />
        ) : groupsQuery.isError && isDenied(groupsQuery.error) ? (
          <DeniedState
            title="No permission to list groups"
            description={
              <>
                This token cannot list <span className="font-mono">identity/group/id</span>.
              </>
            }
          />
        ) : groupsQuery.isError ? (
          <ErrorState
            message={errorMessage(groupsQuery.error, 'Failed to load groups')}
            onRetry={() => void groupsQuery.refetch()}
          />
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title="No groups"
            description="Groups bundle entities so they share policies."
          />
        ) : (
          <div className="overflow-x-auto">
            <TableShell>
              <Table>
                <THead>
                  <Tr>
                    <Th>Group</Th>
                    {showGroupType ? <Th>Type</Th> : null}
                    {showGroupAlias ? <Th>Alias</Th> : null}
                    {showGroupMembers ? <Th>Members</Th> : null}
                  </Tr>
                </THead>
                <tbody>
                  {groups.map((group) => {
                    const expanded = expandedGroup === group.id
                    const members =
                      group.memberEntityIds.length + group.memberGroupIds.length > 0
                        ? `${group.memberEntityIds.length} entities · ${group.memberGroupIds.length} groups`
                        : '—'
                    return (
                      <Fragment key={group.id}>
                        <Tr
                          interactive
                          onClick={() => setExpandedGroup(expanded ? null : group.id)}
                        >
                          <Td>
                            <span className="flex min-w-0 items-center gap-1.5">
                              {expanded ? (
                                <ChevronDown className="size-4 shrink-0 text-fg-subtle" />
                              ) : (
                                <ChevronRight className="size-4 shrink-0 text-fg-subtle" />
                              )}
                              <span className="truncate font-mono">{group.name}</span>
                            </span>
                          </Td>
                          {showGroupType ? (
                            <Td className="text-fg-muted">{group.type || '—'}</Td>
                          ) : null}
                          {showGroupAlias ? (
                            <Td className="font-mono text-fg-muted">{group.aliasName || '—'}</Td>
                          ) : null}
                          {showGroupMembers ? <Td className="text-fg-muted">{members}</Td> : null}
                        </Tr>
                        {expanded ? (
                          <Tr key={`${group.id}-detail`}>
                            <Td colSpan={groupColSpan} className="py-3">
                              {groupDetailQuery.isPending ? (
                                <Skeleton className="h-16 w-full" />
                              ) : groupDetailQuery.isError ? (
                                <p className="text-sm text-danger">
                                  {errorMessage(groupDetailQuery.error, 'Failed to load group')}
                                </p>
                              ) : groupDetailQuery.data ? (
                                <PropertyList
                                  columns={3}
                                  items={[
                                    {
                                      label: 'Policies',
                                      mono: true,
                                      value: groupDetailQuery.data.policies.join(', ') || '—',
                                    },
                                    {
                                      label: 'Member entities',
                                      mono: true,
                                      value: String(groupDetailQuery.data.memberEntityIds.length),
                                    },
                                    {
                                      label: 'Member groups',
                                      mono: true,
                                      value: String(groupDetailQuery.data.memberGroupIds.length),
                                    },
                                  ]}
                                />
                              ) : null}
                            </Td>
                          </Tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </Table>
            </TableShell>
          </div>
        )}
      </Section>
    </div>
  )
}

/* ------------------------------------------------------------- Auth methods */

function AuthMethodsTab() {
  const client = useOpenBaoClient()
  const [filter, setFilter] = useState('')
  const query = useQuery({
    ...baoQueries.authMethods(client),
    placeholderData: keepPreviousData,
  })
  const rows = useMemo(() => {
    const all = query.data ?? []
    const q = filter.trim().toLowerCase()
    if (!q) return all
    return all.filter(
      (entry) =>
        entry.path.toLowerCase().includes(q) ||
        entry.type.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q),
    )
  }, [query.data, filter])

  const allEntries = query.data ?? []
  const showAuthTtl = allEntries.some((entry) => entry.defaultLeaseTtl > 0)
  const showAuthDescription = allEntries.some((entry) => Boolean(entry.description))

  return (
    <div className="flex flex-col gap-3">
      {allEntries.length >= FILTER_MIN_ROWS ? (
        <div className="flex justify-end">
          <FilterInput
            value={filter}
            onChange={setFilter}
            placeholder="Filter auth methods"
            label="Filter auth methods"
          />
        </div>
      ) : null}
      {query.isPending ? (
        <TableSkeleton />
      ) : query.isError && isDenied(query.error) ? (
        <DeniedState
          title="No permission to list auth methods"
          description={
            <>
              This token cannot read <span className="font-mono">sys/auth</span>.
            </>
          }
        />
      ) : query.isError ? (
        <ErrorState
          message={errorMessage(query.error, 'Failed to load auth methods')}
          onRetry={() => void query.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={filter.trim() ? <SearchX /> : <KeyRound />}
          title={filter.trim() ? 'No matching auth methods' : 'No auth methods'}
          description="Auth methods enabled on this server will appear here."
        />
      ) : (
        <ScrollableTable>
          <Table>
            <THead>
              <Tr>
                <Th>Path</Th>
                {showAuthTtl ? <Th className="w-40">Default lease TTL</Th> : null}
                {showAuthDescription ? <Th>Description</Th> : null}
              </Tr>
            </THead>
            <tbody>
              {rows.map((entry) => (
                <Tr key={entry.path}>
                  <Td className="font-mono">
                    {entry.path}
                    {entry.type ? <span className="text-fg-muted"> · {entry.type}</span> : null}
                  </Td>
                  {showAuthTtl ? (
                    <Td className="font-mono tabular-nums text-fg-muted">
                      {entry.defaultLeaseTtl > 0 ? formatDuration(entry.defaultLeaseTtl) : '—'}
                    </Td>
                  ) : null}
                  {showAuthDescription ? (
                    <Td
                      className="max-w-xs truncate text-fg-muted"
                      title={entry.description || undefined}
                    >
                      {entry.description || <span className="text-fg-subtle">—</span>}
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        </ScrollableTable>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------- Mounts */

function MountsTab() {
  const client = useOpenBaoClient()
  const [filter, setFilter] = useState('')
  const query = useQuery({
    ...baoQueries.sysMounts(client),
    placeholderData: keepPreviousData,
  })
  const rows = useMemo(() => {
    const all = (query.data ?? []).filter((entry) => entry.path !== 'sys/' && entry.path !== 'sys')
    const q = filter.trim().toLowerCase()
    if (!q) return all
    return all.filter(
      (entry) =>
        entry.path.toLowerCase().includes(q) ||
        entry.type.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q),
    )
  }, [query.data, filter])

  const allMounts = (query.data ?? []).filter(
    (entry) => entry.path !== 'sys/' && entry.path !== 'sys',
  )
  const showMountVersion = allMounts.some((entry) => mountVersionLabel(entry) !== '—')
  const showMountDescription = allMounts.some((entry) => Boolean(entry.description))

  return (
    <div className="flex flex-col gap-3">
      {allMounts.length >= FILTER_MIN_ROWS ? (
        <div className="flex justify-end">
          <FilterInput
            value={filter}
            onChange={setFilter}
            placeholder="Filter mounts"
            label="Filter mounts"
          />
        </div>
      ) : null}
      {query.isPending ? (
        <TableSkeleton />
      ) : query.isError && isDenied(query.error) ? (
        <DeniedState
          title="No permission to list mounts"
          description={
            <>
              This token cannot read <span className="font-mono">sys/mounts</span>.
            </>
          }
        />
      ) : query.isError ? (
        <ErrorState
          message={errorMessage(query.error, 'Failed to load mounts')}
          onRetry={() => void query.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={filter.trim() ? <SearchX /> : <Layers />}
          title={filter.trim() ? 'No matching mounts' : 'No mounts'}
          description="Mounts enabled on this server will appear here."
        />
      ) : (
        <ScrollableTable>
          <Table>
            <THead>
              <Tr>
                <Th>Path</Th>
                <Th>Type</Th>
                {showMountVersion ? <Th>Version</Th> : null}
                {showMountDescription ? <Th>Description</Th> : null}
              </Tr>
            </THead>
            <tbody>
              {rows.map((entry) => (
                <Tr key={entry.path}>
                  <Td className="font-mono">{entry.path}</Td>
                  <Td className="font-mono text-fg-muted">{entry.type}</Td>
                  {showMountVersion ? (
                    <Td
                      className="max-w-48 truncate font-mono text-xs text-fg-muted"
                      title={mountVersionLabel(entry)}
                    >
                      {mountVersionLabel(entry)}
                    </Td>
                  ) : null}
                  {showMountDescription ? (
                    <Td
                      className="max-w-xs truncate text-fg-muted"
                      title={entry.description || undefined}
                    >
                      {entry.description || <span className="text-fg-subtle">—</span>}
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        </ScrollableTable>
      )}
    </div>
  )
}
