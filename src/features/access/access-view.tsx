import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  FileCode2,
  KeyRound,
  Layers,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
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
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { clearAuthSession, useOpenBaoClient, useTokenLease } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { UiMountEntry } from '@/lib/openbao/schemas'
import { cn, copyToClipboard, formatDuration, formatRelativeTime } from '@/lib/utils'

export type AccessTab = 'session' | 'capabilities' | 'policies' | 'mounts'

export interface AccessViewProps {
  activeTab: AccessTab
  selectedPolicy?: string
  onTabChange: (tab: AccessTab) => void
  onSelectPolicy: (policy?: string) => void
  onInspectPolicy?: (policy: string) => void
}

const DEFAULT_CAPABILITY_PATHS = [
  'secret/data/payments-api/development',
  'secret/data/payments-api/production',
  'transit/encrypt/app-pii',
  'sys/policies/acl/*',
].join('\n')

const PROTECTED_POLICIES = new Set(['root', 'default'])

const HCL_TEMPLATE = `# Example KV v2 & Transit policy
path "secret/metadata/*" {
  capabilities = ["list", "read"]
}

path "secret/data/payments-api/development" {
  capabilities = ["create", "read", "update", "patch", "delete"]
}

path "transit/encrypt/app-pii" {
  capabilities = ["update"]
}
`

const capabilitiesFormSchema = z.object({
  pathsText: z.string().refine(
    (val) =>
      val
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0).length > 0,
    'Enter at least one OpenBao path (one per line)',
  ),
})

const policyFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Policy name is required')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dots, underscores, or hyphens'),
  policy: z.string().trim().min(1, 'HCL policy body is required'),
})

function formatFieldError(err: unknown): string {
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

function isAccessTab(value: unknown): value is AccessTab {
  return (
    value === 'session' || value === 'capabilities' || value === 'policies' || value === 'mounts'
  )
}

function capabilityBadgeClass(cap: string): string {
  switch (cap.toLowerCase()) {
    case 'root':
      return 'border-danger/45 bg-danger/20 text-danger font-semibold'
    case 'sudo':
      return 'border-warning/40 bg-warning/15 text-warning font-semibold'
    case 'deny':
      return 'border-danger/45 bg-danger/15 text-danger'
    case 'create':
      return 'border-success/35 bg-success/15 text-success'
    case 'read':
      return 'border-accent/35 bg-accent-soft text-accent'
    case 'update':
      return 'border-info/35 bg-info/15 text-info'
    case 'patch':
      return 'border-info/30 bg-info/10 text-info'
    case 'delete':
      return 'border-danger/35 bg-danger/10 text-danger'
    case 'list':
      return 'border-hairline-strong bg-surface-elevated text-fg'
    default:
      return 'border-hairline bg-surface-elevated text-fg-muted'
  }
}

function parseMountVersion(entry: UiMountEntry): string {
  const kvVersion = entry.options?.version
  if (entry.type === 'kv' && (kvVersion === '2' || kvVersion === 2)) {
    return 'KV v2'
  }
  if (entry.type === 'kv' && (kvVersion === '1' || kvVersion === 1)) {
    return 'KV v1'
  }
  const running = entry.running_plugin_version?.trim()
  if (running) return running
  const plugin = entry.plugin_version?.trim()
  if (plugin) return plugin
  return 'builtin'
}

export function AccessView({
  activeTab,
  selectedPolicy,
  onTabChange,
  onSelectPolicy,
  onInspectPolicy,
}: AccessViewProps) {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
        {/* Page Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <Badge variant="default">Governance</Badge>
              <Badge variant="outline" className="font-mono text-[10px]">
                sys/* · auth/token/*
              </Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg">
              Access, Capabilities &amp; Policies
            </h1>
            <p className="mt-1 text-xs text-fg-muted">
              Inspect your active token lease, evaluate effective path capabilities, manage ACL
              policies, and review mounted secret &amp; auth engines.
            </p>
          </div>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(next) => {
            if (isAccessTab(next)) {
              onTabChange(next)
            }
          }}
        >
          <TabsList className="flex w-full flex-wrap sm:w-fit">
            <TabsTrigger value="session">
              <UserCheck className="size-3.5" />
              Session
            </TabsTrigger>
            <TabsTrigger value="capabilities">
              <ShieldCheck className="size-3.5" />
              Capabilities Tester
            </TabsTrigger>
            <TabsTrigger value="policies">
              <FileCode2 className="size-3.5" />
              ACL Policies
            </TabsTrigger>
            <TabsTrigger value="mounts">
              <Layers className="size-3.5" />
              Mounts
            </TabsTrigger>
          </TabsList>

          <TabsContent value="session">
            <SessionTab
              onInspectPolicy={(policy) => {
                if (onInspectPolicy) {
                  onInspectPolicy(policy)
                } else {
                  onSelectPolicy(policy)
                  onTabChange('policies')
                }
              }}
            />
          </TabsContent>

          <TabsContent value="capabilities">
            <CapabilitiesTab />
          </TabsContent>

          <TabsContent value="policies">
            <PoliciesTab
              selectedPolicy={selectedPolicy}
              onSelectPolicy={onSelectPolicy}
              onTestCapabilities={() => onTabChange('capabilities')}
            />
          </TabsContent>

          <TabsContent value="mounts">
            <MountsTab />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab 1: Session & Token Self Inspection
// ---------------------------------------------------------------------------

function SessionTab({ onInspectPolicy }: { onInspectPolicy: (policy: string) => void }) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { tokenInfo, isLoading, remainingSeconds, isRenewing, renewNow } = useTokenLease({
    tick: true,
  })

  const [copiedAccessor, setCopiedAccessor] = useState(false)
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false)
  const [revoking, setRevoking] = useState(false)

  async function handleCopyAccessor() {
    if (!tokenInfo?.accessor) return
    const ok = await copyToClipboard(tokenInfo.accessor)
    if (!ok) {
      toast.error('Clipboard access denied by browser')
      return
    }
    setCopiedAccessor(true)
    toast.success('Copied token accessor')
    window.setTimeout(() => setCopiedAccessor(false), 1600)
  }

  async function handleRevokeSelf() {
    setRevoking(true)
    try {
      await client.revokeSelf()
      toast.success('Token revoked and session cleared')
      clearAuthSession(queryClient)
      setRevokeDialogOpen(false)
      void navigate({ to: '/login', search: {} })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke token')
    } finally {
      setRevoking(false)
    }
  }

  if (isLoading) {
    return (
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-56 rounded-xl lg:col-span-2" />
        <Skeleton className="h-56 rounded-xl" />
        <Skeleton className="h-44 rounded-xl lg:col-span-3" />
      </div>
    )
  }

  if (!tokenInfo) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
          <ShieldAlert className="mb-2 size-6 text-warning" />
          <p className="text-sm font-medium text-fg">Unable to inspect active token</p>
          <p className="mt-1 text-xs text-fg-muted">
            Verify that your token has <code className="font-mono">auth/token/lookup-self</code>{' '}
            access.
          </p>
        </CardContent>
      </Card>
    )
  }

  const creationDate =
    tokenInfo.creation_time > 0 ? new Date(tokenInfo.creation_time * 1000).toLocaleString() : '—'
  const creationIso =
    tokenInfo.creation_time > 0 ? new Date(tokenInfo.creation_time * 1000).toISOString() : null
  const expireDisplay = tokenInfo.expire_time
    ? new Date(tokenInfo.expire_time).toLocaleString()
    : 'Non-expiring'
  const ttlRatio =
    remainingSeconds !== null && tokenInfo.creation_ttl > 0
      ? Math.min(100, Math.max(0, Math.round((remainingSeconds / tokenInfo.creation_ttl) * 100)))
      : null
  const metaEntries = Object.entries(tokenInfo.meta ?? {})

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Identity Details */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="size-4 text-accent" />
                Active Token Identity
              </CardTitle>
              <CardDescription>
                Live metadata returned by{' '}
                <code className="font-mono">/v1/auth/token/lookup-self</code>
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="font-mono">
                {tokenInfo.type || 'service'}
              </Badge>
              {tokenInfo.orphan ? <Badge variant="secondary">orphan</Badge> : null}
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <DetailField label="Display Name" value={tokenInfo.display_name || 'token'} mono />
            <DetailField label="Auth Path" value={tokenInfo.path || 'auth/token/create'} mono />
            <div className="space-y-1">
              <div className="text-[11px] font-medium tracking-wide text-fg-subtle uppercase">
                Accessor
              </div>
              <div className="flex items-center gap-2">
                <code className="truncate rounded-md border border-hairline bg-canvas/80 px-2 py-1 font-mono text-xs text-fg">
                  {tokenInfo.accessor || '—'}
                </code>
                {tokenInfo.accessor ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => void handleCopyAccessor()}
                    aria-label="Copy accessor"
                  >
                    {copiedAccessor ? (
                      <Check className="size-3.5 text-success" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </Button>
                ) : null}
              </div>
            </div>
            <DetailField label="Entity ID" value={tokenInfo.entity_id || '—'} mono />
            <DetailField
              label="Created"
              value={creationIso ? `${creationDate} (${formatRelativeTime(creationIso)})` : '—'}
            />
            <DetailField
              label="Remaining Uses"
              value={tokenInfo.num_uses === 0 ? 'Unlimited' : String(tokenInfo.num_uses)}
              mono
            />
          </CardContent>
        </Card>

        {/* Live Lease Countdown */}
        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <Clock className="size-4 text-info" />
                Live Lease TTL
              </span>
              <Badge variant={tokenInfo.renewable ? 'success' : 'secondary'}>
                {tokenInfo.renewable ? 'Renewable' : 'Fixed'}
              </Badge>
            </CardTitle>
            <CardDescription>Expires: {expireDisplay}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div
                className={cn(
                  'font-mono text-3xl font-semibold tracking-tight tabular-nums',
                  remainingSeconds !== null && remainingSeconds <= 120 ? 'text-warning' : 'text-fg',
                )}
              >
                {remainingSeconds !== null ? formatDuration(remainingSeconds) : '∞ Non-expiring'}
              </div>
              {tokenInfo.creation_ttl > 0 ? (
                <p className="mt-1 font-mono text-[11px] text-fg-subtle">
                  Creation TTL: {formatDuration(tokenInfo.creation_ttl)}
                  {tokenInfo.explicit_max_ttl > 0
                    ? ` · Max: ${formatDuration(tokenInfo.explicit_max_ttl)}`
                    : ''}
                </p>
              ) : null}
            </div>

            {ttlRatio !== null ? (
              <div className="space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all duration-500',
                      ttlRatio < 20 ? 'bg-warning' : 'bg-accent',
                    )}
                    style={{ width: `${ttlRatio}%` }}
                  />
                </div>
                <div className="flex justify-between font-mono text-[10px] text-fg-subtle">
                  <span>{ttlRatio}% remaining</span>
                  <span>auto-renews &lt; 15%</span>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                className="flex-1"
                disabled={!tokenInfo.renewable || isRenewing}
                onClick={() => void renewNow()}
              >
                <RefreshCw className={cn('size-3.5', isRenewing && 'animate-spin')} />
                {isRenewing ? 'Renewing…' : 'Renew Token'}
              </Button>
              <Button size="sm" variant="destructive" onClick={() => setRevokeDialogOpen(true)}>
                <Trash2 className="size-3.5" />
                Revoke Self
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Policies & Token Metadata */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="size-4 text-accent" />
              Attached Policies ({tokenInfo.policies.length})
            </CardTitle>
            <CardDescription>
              Click any policy to inspect its HCL rules in the ACL Policies tab.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {tokenInfo.policies.length === 0 ? (
              <p className="text-xs text-fg-subtle">No policies attached to this token.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {tokenInfo.policies.map((policy) => (
                  <button
                    key={policy}
                    type="button"
                    onClick={() => onInspectPolicy(policy)}
                    className="cursor-pointer transition-transform hover:scale-[1.02]"
                  >
                    <Badge
                      variant={policy === 'root' ? 'danger' : 'default'}
                      className="px-2.5 py-1 font-mono text-xs"
                    >
                      {policy}
                    </Badge>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-accent" />
              Token Metadata ({metaEntries.length})
            </CardTitle>
            <CardDescription>Key-value labels attached when this token was minted.</CardDescription>
          </CardHeader>
          <CardContent>
            {metaEntries.length === 0 ? (
              <p className="text-xs text-fg-subtle">No custom metadata attached to this token.</p>
            ) : (
              <div className="divide-y divide-hairline rounded-lg border border-hairline bg-canvas/50">
                {metaEntries.map(([key, val]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-4 px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-fg-muted">{key}</span>
                    <span className="truncate font-mono text-fg">{val}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Revoke Self Confirmation */}
      <AlertDialog open={revokeDialogOpen} onOpenChange={setRevokeDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-danger">
              <AlertTriangle className="size-4" />
              Revoke Current Token?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This immediately calls{' '}
              <code className="font-mono">POST /v1/auth/token/revoke-self</code> and permanently
              invalidates your active token ({tokenInfo.display_name}). Any child leases created by
              this token will also be revoked, and you will be signed out.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              variant="outline"
              onClick={() => setRevokeDialogOpen(false)}
              disabled={revoking}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleRevokeSelf()}
              disabled={revoking}
            >
              {revoking ? 'Revoking…' : 'Revoke & Sign Out'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab 2: Interactive Path Capabilities Tester
// ---------------------------------------------------------------------------

function CapabilitiesTab() {
  const client = useOpenBaoClient()
  const [results, setResults] = useState<Array<{ path: string; capabilities: string[] }>>([])
  const [evalError, setEvalError] = useState<string | null>(null)
  const [isEvaluating, setIsEvaluating] = useState(false)
  const initialEvalDoneRef = useRef(false)

  const evaluatePaths = useCallback(
    async (rawText: string) => {
      const paths = Array.from(
        new Set(
          rawText
            .split('\n')
            .map((line) => line.trim().replace(/^\/+/, ''))
            .filter((line) => line.length > 0),
        ),
      )
      if (paths.length === 0) return

      setIsEvaluating(true)
      setEvalError(null)
      try {
        const capMap = await client.capabilitiesSelf(paths)
        setResults(
          paths.map((path) => ({
            path,
            capabilities: capMap[path] ?? ['deny'],
          })),
        )
      } catch (err) {
        const msg =
          err instanceof OpenBaoError
            ? err.errors[0] || `HTTP ${err.status}`
            : err instanceof Error
              ? err.message
              : 'Failed to evaluate path capabilities'
        setEvalError(msg)
        toast.error(msg)
      } finally {
        setIsEvaluating(false)
      }
    },
    [client],
  )

  const form = useForm({
    defaultValues: {
      pathsText: DEFAULT_CAPABILITY_PATHS,
    },
    validators: {
      onChange: capabilitiesFormSchema,
    },
    onSubmit: async ({ value }) => {
      await evaluatePaths(value.pathsText)
    },
  })

  useEffect(() => {
    if (initialEvalDoneRef.current) return
    initialEvalDoneRef.current = true
    void evaluatePaths(DEFAULT_CAPABILITY_PATHS)
  }, [evaluatePaths])

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      {/* Input Form */}
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-accent" />
            Path Capabilities Tester
          </CardTitle>
          <CardDescription>
            Evaluate effective capabilities for your current token via{' '}
            <code className="font-mono">POST /v1/sys/capabilities-self</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              e.stopPropagation()
              void form.handleSubmit()
            }}
            className="space-y-4"
          >
            <form.Field
              name="pathsText"
              validators={{ onChange: capabilitiesFormSchema.shape.pathsText }}
            >
              {(field) => {
                const err = field.state.meta.errors[0]
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="cap-paths">OpenBao Paths (one per line)</Label>
                      <button
                        type="button"
                        onClick={() => field.handleChange(DEFAULT_CAPABILITY_PATHS)}
                        className="cursor-pointer text-[11px] font-medium text-accent hover:underline"
                      >
                        Reset samples
                      </button>
                    </div>
                    <Textarea
                      id="cap-paths"
                      rows={8}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="secret/data/payments-api/development"
                      className="font-mono text-xs leading-relaxed"
                    />
                    {field.state.meta.isTouched && err ? (
                      <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                    ) : null}
                  </div>
                )
              }}
            </form.Field>

            <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
              {([isSubmitting, canSubmit]) => (
                <Button
                  type="submit"
                  className="w-full"
                  disabled={!canSubmit || isSubmitting || isEvaluating}
                >
                  <Play className="size-3.5" />
                  {isSubmitting || isEvaluating ? 'Evaluating…' : 'Check Capabilities'}
                </Button>
              )}
            </form.Subscribe>

            {/* Legend */}
            <div className="rounded-lg border border-hairline bg-canvas/60 p-3">
              <div className="mb-2 text-[10px] font-semibold tracking-wider text-fg-subtle uppercase">
                Capability Legend
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    'create',
                    'read',
                    'update',
                    'patch',
                    'delete',
                    'list',
                    'sudo',
                    'deny',
                    'root',
                  ] as const
                ).map((cap) => (
                  <span
                    key={cap}
                    className={cn(
                      'inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[10px]',
                      capabilityBadgeClass(cap),
                    )}
                  >
                    {cap}
                  </span>
                ))}
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Results Table */}
      <Card className="lg:col-span-3">
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>Evaluated Capabilities</CardTitle>
            <CardDescription>
              {results.length > 0
                ? `${results.length} path${results.length === 1 ? '' : 's'} evaluated against your active token`
                : 'Submit paths to inspect effective ACL permissions.'}
            </CardDescription>
          </div>
          {results.length > 0 ? (
            <Badge variant="outline" className="font-mono tabular-nums">
              {results.length} paths
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent>
          {evalError ? (
            <div className="mb-4 rounded-xl border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
              {evalError}
            </div>
          ) : null}

          {isEvaluating && results.length === 0 ? (
            <div className="space-y-2.5">
              <Skeleton className="h-12 rounded-lg" />
              <Skeleton className="h-12 rounded-lg" />
              <Skeleton className="h-12 rounded-lg" />
            </div>
          ) : results.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-hairline py-12 text-center">
              <ShieldCheck className="mb-2 size-6 text-fg-subtle" />
              <p className="text-xs font-medium text-fg">No paths evaluated yet</p>
              <p className="mt-1 text-[11px] text-fg-muted">
                Enter one or more OpenBao paths and click Check Capabilities.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-canvas/50">
              {results.map((row) => (
                <div
                  key={row.path}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <code className="truncate font-mono text-xs text-fg">{row.path}</code>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {row.capabilities.map((cap) => (
                      <span
                        key={`${row.path}-${cap}`}
                        className={cn(
                          'inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px]',
                          capabilityBadgeClass(cap),
                        )}
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab 3: ACL Policies Manager
// ---------------------------------------------------------------------------

function PoliciesTab({
  selectedPolicy,
  onSelectPolicy,
  onTestCapabilities,
}: {
  selectedPolicy?: string
  onSelectPolicy: (policy?: string) => void
  onTestCapabilities: () => void
}) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const [filter, setFilter] = useState('')
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null)
  const [editorInitial, setEditorInitial] = useState<{ name: string; policy: string }>({
    name: '',
    policy: HCL_TEMPLATE,
  })
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const policiesQuery = useQuery(baoQueries.policies(client))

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

  const filteredPolicies = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return policies
    return policies.filter((p) => p.toLowerCase().includes(q))
  }, [policies, filter])

  const effectivePolicy = selectedPolicy || policies[0] || ''

  const policyDetailQuery = useQuery({
    ...baoQueries.policy(client, effectivePolicy),
    enabled: Boolean(effectivePolicy) && effectivePolicy !== 'root',
  })

  const isPermissionDenied =
    policiesQuery.error instanceof OpenBaoError && policiesQuery.error.isPermissionDenied

  function openCreateDialog() {
    setEditorInitial({ name: '', policy: HCL_TEMPLATE })
    setEditorMode('create')
  }

  function openEditDialog(name: string, policyBody: string) {
    setEditorInitial({ name, policy: policyBody })
    setEditorMode('edit')
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await client.deletePolicy(deleteTarget)
      toast.success(`Deleted policy "${deleteTarget}"`)
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policies() })
      queryClient.removeQueries({ queryKey: baoQueryKeys.policy(deleteTarget) })
      if (selectedPolicy === deleteTarget) {
        onSelectPolicy(undefined)
      }
      setDeleteTarget(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete policy')
    } finally {
      setDeleting(false)
    }
  }

  if (isPermissionDenied) {
    return (
      <Card className="border-warning/35">
        <CardContent className="flex flex-col items-center justify-center py-14 text-center">
          <div className="mb-3 flex size-11 items-center justify-center rounded-2xl border border-warning/35 bg-warning/10 text-warning">
            <Lock className="size-5" />
          </div>
          <h3 className="text-sm font-semibold text-fg">Permission Denied (403)</h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-fg-muted">
            Your active token does not have <code className="font-mono">list</code> permission on{' '}
            <code className="font-mono">sys/policies/acl</code>. Switch to a privileged token or
            verify your effective permissions in the Capabilities Tester.
          </p>
          <Button variant="outline" size="sm" className="mt-4" onClick={onTestCapabilities}>
            <ShieldCheck className="size-3.5" />
            Open Capabilities Tester
          </Button>
        </CardContent>
      </Card>
    )
  }

  if (policiesQuery.isError) {
    return (
      <Card className="border-danger/35">
        <CardContent className="py-10 text-center text-xs text-danger">
          {policiesQuery.error instanceof Error
            ? policiesQuery.error.message
            : 'Failed to load ACL policies'}
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left Rail: Policy List */}
      <Card className="lg:col-span-4">
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>ACL Policies ({policies.length})</CardTitle>
            <CardDescription>/v1/sys/policies/acl</CardDescription>
          </div>
          <Button size="xs" onClick={openCreateDialog}>
            <Plus className="size-3.5" />
            New Policy
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter policies…"
              className="h-8 pl-8 text-xs"
            />
          </div>

          {policiesQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-9 rounded-lg" />
              <Skeleton className="h-9 rounded-lg" />
              <Skeleton className="h-9 rounded-lg" />
            </div>
          ) : filteredPolicies.length === 0 ? (
            <p className="py-6 text-center text-xs text-fg-subtle">No matching policies found.</p>
          ) : (
            <div className="max-h-[480px] space-y-1 overflow-y-auto pr-0.5">
              {filteredPolicies.map((name) => {
                const active = name === effectivePolicy
                const isProtected = PROTECTED_POLICIES.has(name)
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onSelectPolicy(name)}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                      active
                        ? 'border-accent/45 bg-accent-soft text-accent'
                        : 'border-transparent bg-canvas/50 text-fg-muted hover:border-hairline hover:bg-surface-elevated hover:text-fg',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FileCode2 className="size-3.5 shrink-0" />
                      <span className="truncate font-mono font-medium">{name}</span>
                    </span>
                    {isProtected ? (
                      <Badge
                        variant={name === 'root' ? 'danger' : 'secondary'}
                        className="text-[9px]"
                      >
                        built-in
                      </Badge>
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Right Panel: Policy Inspector */}
      <Card className="lg:col-span-8">
        {!effectivePolicy ? (
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <FileCode2 className="mb-2 size-6 text-fg-subtle" />
            <p className="text-sm font-medium text-fg">Select a policy to inspect</p>
            <p className="mt-1 text-xs text-fg-muted">
              Choose an ACL policy from the left panel or create a new one.
            </p>
          </CardContent>
        ) : (
          <>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="font-mono text-base">{effectivePolicy}</CardTitle>
                  {PROTECTED_POLICIES.has(effectivePolicy) ? (
                    <Badge variant={effectivePolicy === 'root' ? 'danger' : 'secondary'}>
                      Protected built-in
                    </Badge>
                  ) : (
                    <Badge variant="outline">Custom ACL</Badge>
                  )}
                </div>
                <CardDescription className="mt-1 font-mono text-[11px]">
                  sys/policies/acl/{effectivePolicy}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {effectivePolicy !== 'root' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!policyDetailQuery.data}
                    onClick={() => {
                      if (policyDetailQuery.data) {
                        openEditDialog(effectivePolicy, policyDetailQuery.data.policy)
                      }
                    }}
                  >
                    <Pencil className="size-3.5" />
                    Edit HCL
                  </Button>
                ) : null}
                {!PROTECTED_POLICIES.has(effectivePolicy) ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setDeleteTarget(effectivePolicy)}
                  >
                    <Trash2 className="size-3.5" />
                    Delete
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent>
              {effectivePolicy === 'root' ? (
                <div className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-xs leading-relaxed text-fg">
                  <div className="mb-1 flex items-center gap-2 font-semibold text-danger">
                    <ShieldAlert className="size-4" />
                    Built-in Root Policy
                  </div>
                  <p className="text-fg-muted">
                    The <code className="font-mono text-fg">root</code> policy is a built-in
                    superuser policy managed internally by OpenBao. It grants unrestricted access to
                    all paths and cannot be modified or deleted.
                  </p>
                </div>
              ) : policyDetailQuery.isLoading ? (
                <Skeleton className="h-64 rounded-lg" />
              ) : policyDetailQuery.isError ? (
                <div className="rounded-xl border border-danger/35 bg-danger/10 px-4 py-3 text-xs text-danger">
                  {policyDetailQuery.error instanceof OpenBaoError &&
                  policyDetailQuery.error.isPermissionDenied
                    ? `Permission denied reading policy "${effectivePolicy}".`
                    : policyDetailQuery.error instanceof Error
                      ? policyDetailQuery.error.message
                      : 'Failed to load policy HCL'}
                </div>
              ) : policyDetailQuery.data ? (
                <CodeBlock
                  value={policyDetailQuery.data.policy || '# Empty policy'}
                  label={`${effectivePolicy}.hcl`}
                  maxHeightClass="max-h-[460px]"
                />
              ) : null}
            </CardContent>
          </>
        )}
      </Card>

      {/* Create / Edit Policy Modal */}
      {editorMode ? (
        <PolicyEditorDialog
          mode={editorMode}
          initialName={editorInitial.name}
          initialPolicy={editorInitial.policy}
          onClose={() => setEditorMode(null)}
          onSaved={async (savedName) => {
            await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policies() })
            await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policy(savedName) })
            onSelectPolicy(savedName)
            setEditorMode(null)
          }}
        />
      ) : null}

      {/* Delete Policy AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete ACL Policy?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently delete policy <code className="font-mono text-fg">{deleteTarget}</code>?
              Any tokens referencing this policy will lose the capabilities it granted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
            >
              {deleting ? 'Deleting…' : 'Delete Policy'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function PolicyEditorDialog({
  mode,
  initialName,
  initialPolicy,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit'
  initialName: string
  initialPolicy: string
  onClose: () => void
  onSaved: (name: string) => Promise<void>
}) {
  const client = useOpenBaoClient()

  const form = useForm({
    defaultValues: {
      name: initialName,
      policy: initialPolicy,
    },
    validators: {
      onChange: policyFormSchema,
    },
    onSubmit: async ({ value }) => {
      const cleanName = value.name.trim()
      if (cleanName === 'root') {
        toast.error('The built-in root policy cannot be modified')
        return
      }
      try {
        await client.writePolicy(cleanName, value.policy)
        toast.success(
          mode === 'create' ? `Created policy "${cleanName}"` : `Updated policy "${cleanName}"`,
        )
        await onSaved(cleanName)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to save policy')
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
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Create ACL Policy' : `Edit Policy: ${initialName}`}
          </DialogTitle>
          <DialogDescription>
            Write OpenBao HCL policy rules via{' '}
            <code className="font-mono">PUT /v1/sys/policies/acl/&lt;name&gt;</code>.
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
          <form.Field name="name" validators={{ onChange: policyFormSchema.shape.name }}>
            {(field) => {
              const err = field.state.meta.errors[0]
              return (
                <div className="space-y-1.5">
                  <Label htmlFor="policy-name">Policy Name</Label>
                  <Input
                    id="policy-name"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    disabled={mode === 'edit'}
                    placeholder="payments-readonly"
                    className="font-mono text-xs"
                    autoFocus={mode === 'create'}
                  />
                  {field.state.meta.isTouched && err ? (
                    <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                  ) : null}
                </div>
              )
            }}
          </form.Field>

          <form.Field name="policy" validators={{ onChange: policyFormSchema.shape.policy }}>
            {(field) => {
              const err = field.state.meta.errors[0]
              return (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="policy-hcl">HCL Policy Definition</Label>
                    {mode === 'create' ? (
                      <button
                        type="button"
                        onClick={() => field.handleChange(HCL_TEMPLATE)}
                        className="cursor-pointer text-[11px] font-medium text-accent hover:underline"
                      >
                        Insert template
                      </button>
                    ) : null}
                  </div>
                  <Textarea
                    id="policy-hcl"
                    rows={12}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    className="font-mono text-xs leading-relaxed"
                    autoFocus={mode === 'edit'}
                  />
                  {field.state.meta.isTouched && err ? (
                    <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                  ) : null}
                </div>
              )
            }}
          </form.Field>

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
              {([isSubmitting, canSubmit]) => (
                <Button type="submit" disabled={!canSubmit || isSubmitting}>
                  {isSubmitting ? 'Saving…' : mode === 'create' ? 'Create Policy' : 'Save Changes'}
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Tab 4: Secret & Auth Mounts
// ---------------------------------------------------------------------------

function MountsTab() {
  const client = useOpenBaoClient()
  const mountsQuery = useQuery(baoQueries.mounts(client))
  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState<'all' | 'secret' | 'auth'>('all')

  const rows = useMemo(() => {
    const secretRows = Object.entries(mountsQuery.data?.secret ?? {}).map(([path, entry]) => ({
      kind: 'secret' as const,
      path,
      entry,
    }))
    const authRows = Object.entries(mountsQuery.data?.auth ?? {}).map(([path, entry]) => ({
      kind: 'auth' as const,
      path: `auth/${path}`,
      entry,
    }))
    const all = [...secretRows, ...authRows].sort((a, b) => a.path.localeCompare(b.path))
    const q = search.trim().toLowerCase()
    return all.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false
      if (!q) return true
      return (
        item.path.toLowerCase().includes(q) ||
        item.entry.type.toLowerCase().includes(q) ||
        item.entry.description.toLowerCase().includes(q)
      )
    })
  }, [mountsQuery.data, search, kindFilter])

  const secretCount = Object.keys(mountsQuery.data?.secret ?? {}).length
  const authCount = Object.keys(mountsQuery.data?.auth ?? {}).length

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Layers className="size-4 text-accent" />
            Secret &amp; Auth Mounts
          </CardTitle>
          <CardDescription>
            Discovered via <code className="font-mono">/v1/sys/internal/ui/mounts</code> (
            {secretCount} secret · {authCount} auth)
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-hairline bg-canvas/70 p-0.5">
            {(['all', 'secret', 'auth'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setKindFilter(kind)}
                className={cn(
                  'cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors',
                  kindFilter === kind
                    ? 'bg-surface-elevated text-fg shadow-xs'
                    : 'text-fg-muted hover:text-fg',
                )}
              >
                {kind}
              </button>
            ))}
          </div>
          <div className="relative w-52">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter mounts…"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {mountsQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 rounded-lg" />
            <Skeleton className="h-10 rounded-lg" />
            <Skeleton className="h-10 rounded-lg" />
          </div>
        ) : mountsQuery.isError ? (
          <div className="rounded-xl border border-danger/35 bg-danger/10 px-4 py-3 text-xs text-danger">
            {mountsQuery.error instanceof Error
              ? mountsQuery.error.message
              : 'Failed to load mounts'}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-xs text-fg-subtle">No matching mounts found.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-hairline">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-hairline bg-surface-elevated/60 text-[11px] text-fg-muted">
                  <th className="px-4 py-2.5 font-medium">Mount Path</th>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium">Engine Type</th>
                  <th className="px-4 py-2.5 font-medium">Plugin / Version</th>
                  <th className="px-4 py-2.5 font-medium">Visibility</th>
                  <th className="px-4 py-2.5 font-medium">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline bg-canvas/40">
                {rows.map(({ kind, path, entry }) => {
                  const visibility = entry.config?.listing_visibility || 'default'
                  const versionLabel = parseMountVersion(entry)
                  return (
                    <tr
                      key={`${kind}:${path}`}
                      className="transition-colors hover:bg-surface-hover/40"
                    >
                      <td className="px-4 py-3 font-mono font-medium text-fg">{path}</td>
                      <td className="px-4 py-3">
                        <Badge variant={kind === 'secret' ? 'default' : 'info'}>
                          {kind === 'secret' ? 'secret' : 'auth'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="font-mono">
                          {entry.type}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-fg-muted">
                        {versionLabel}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge
                            variant={visibility === 'unauth' ? 'warning' : 'secondary'}
                            className="font-mono text-[10px]"
                          >
                            {visibility}
                          </Badge>
                          {entry.local ? (
                            <Badge variant="outline" className="text-[10px]">
                              local
                            </Badge>
                          ) : null}
                          {entry.seal_wrap ? (
                            <Badge variant="outline" className="text-[10px]">
                              seal-wrap
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-fg-muted">
                        {entry.description || <span className="text-fg-subtle">—</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function DetailField({
  label,
  value,
  mono = false,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="space-y-1">
      <div className="text-[11px] font-medium tracking-wide text-fg-subtle uppercase">{label}</div>
      <div className={cn('truncate text-xs text-fg', mono && 'font-mono')}>{value}</div>
    </div>
  )
}
