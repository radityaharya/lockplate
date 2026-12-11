import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Copy,
  Database,
  KeyRound,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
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
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries } from '@/lib/openbao/queries'
import { cn, copyToClipboard, formatDuration, normalizeMountPath } from '@/lib/utils'

export interface DatabaseViewProps {
  mount: string
  selectedRole?: string
  onSelectRole: (role?: string) => void
}

interface MintedDbLease {
  uid: string
  role: string
  dbName: string
  leaseId: string
  username: string
  password: string
  renewable: boolean
  initialDuration: number
  expiresAtMs: number
  mintedAtIso: string
  revoked: boolean
}

export function DatabaseView({ mount, selectedRole, onSelectRole }: DatabaseViewProps) {
  const client = useOpenBaoClient()
  const cleanMount = normalizeMountPath(mount)

  const [roleFilter, setRoleFilter] = useState('')
  const [generating, setGenerating] = useState(false)
  const [leases, setLeases] = useState<MintedDbLease[]>([])
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [renewingLeaseId, setRenewingLeaseId] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<MintedDbLease | null>(null)
  const [revoking, setRevoking] = useState(false)

  const rolesQuery = useQuery(baoQueries.dbRoles(client, cleanMount))
  const roles = useMemo(
    () => [...(rolesQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [rolesQuery.data],
  )

  const filteredRoles = useMemo(() => {
    const q = roleFilter.trim().toLowerCase()
    if (!q) return roles
    return roles.filter((r) => r.toLowerCase().includes(q))
  }, [roles, roleFilter])

  const effectiveRole = selectedRole || roles[0] || ''

  const roleDetailQuery = useQuery({
    ...baoQueries.dbRole(client, cleanMount, effectiveRole),
    enabled: Boolean(effectiveRole),
  })

  // Live 1-second TTL ticker whenever we have active non-revoked leases
  const hasActiveLeases = leases.some((l) => !l.revoked)
  useEffect(() => {
    if (!hasActiveLeases) return
    const id = window.setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => window.clearInterval(id)
  }, [hasActiveLeases])

  async function handleGenerateCreds() {
    if (!effectiveRole || generating) return
    setGenerating(true)
    try {
      const creds = await client.generateDbCreds(cleanMount, effectiveRole)
      const now = Date.now()
      const entry: MintedDbLease = {
        uid: `${creds.leaseId || effectiveRole}-${now}`,
        role: effectiveRole,
        dbName: roleDetailQuery.data?.db_name ?? 'postgres',
        leaseId: creds.leaseId,
        username: creds.username,
        password: creds.password,
        renewable: creds.renewable,
        initialDuration: creds.leaseDuration,
        expiresAtMs: now + creds.leaseDuration * 1000,
        mintedAtIso: new Date(now).toISOString(),
        revoked: false,
      }
      setNowMs(now)
      setLeases((prev) => [entry, ...prev])
      toast.success(`Minted dynamic credentials for role "${effectiveRole}"`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate dynamic credentials')
    } finally {
      setGenerating(false)
    }
  }

  async function handleRenewLease(lease: MintedDbLease) {
    if (!lease.leaseId || renewingLeaseId) return
    setRenewingLeaseId(lease.uid)
    try {
      const renewed = await client.renewLease(lease.leaseId)
      const now = Date.now()
      setNowMs(now)
      setLeases((prev) =>
        prev.map((item) =>
          item.uid === lease.uid
            ? {
                ...item,
                leaseId: renewed.leaseId || item.leaseId,
                renewable: renewed.renewable,
                initialDuration: renewed.leaseDuration,
                expiresAtMs: now + renewed.leaseDuration * 1000,
              }
            : item,
        ),
      )
      toast.success(`Lease renewed for ${formatDuration(renewed.leaseDuration)}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to renew lease')
    } finally {
      setRenewingLeaseId(null)
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return
    setRevoking(true)
    try {
      await client.revokeLease(revokeTarget.leaseId)
      setLeases((prev) =>
        prev.map((item) => (item.uid === revokeTarget.uid ? { ...item, revoked: true } : item)),
      )
      toast.success(`Revoked lease for ${revokeTarget.username}`)
      setRevokeTarget(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke lease')
    } finally {
      setRevoking(false)
    }
  }

  function handleDismissLease(uid: string) {
    setLeases((prev) => prev.filter((item) => item.uid !== uid))
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <Badge variant="default">Database Engine</Badge>
              <Badge variant="outline" className="font-mono text-[10px]">
                {cleanMount}/
              </Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg">
              Dynamic Database Credentials
            </h1>
            <p className="mt-1 text-xs text-fg-muted">
              Mint short-lived, role-scoped database credentials on demand with live TTL lease
              tracking, renewal, and instant revocation.
            </p>
          </div>
          {effectiveRole ? (
            <Button size="sm" onClick={() => void handleGenerateCreds()} disabled={generating}>
              <Sparkles className="size-3.5" />
              {generating ? 'Minting Credentials…' : `Generate Dynamic Credentials`}
            </Button>
          ) : null}
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left List: Database Roles */}
          <Card className="h-fit lg:col-span-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="size-4 text-accent" />
                Database Roles ({roles.length})
              </CardTitle>
              <CardDescription>{cleanMount}/roles</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <Input
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  placeholder="Filter roles…"
                  className="h-8 pl-8 text-xs"
                />
              </div>

              {rolesQuery.isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-9 rounded-lg" />
                  <Skeleton className="h-9 rounded-lg" />
                </div>
              ) : rolesQuery.isError ? (
                <div className="rounded-lg border border-danger/35 bg-danger/10 p-3 text-xs text-danger">
                  {rolesQuery.error instanceof OpenBaoError && rolesQuery.error.isPermissionDenied
                    ? `Permission denied listing ${cleanMount}/roles.`
                    : rolesQuery.error instanceof Error
                      ? rolesQuery.error.message
                      : 'Failed to load database roles'}
                </div>
              ) : filteredRoles.length === 0 ? (
                <p className="py-6 text-center text-xs text-fg-subtle">
                  {roles.length === 0 ? 'No database roles configured.' : 'No matching roles.'}
                </p>
              ) : (
                <div className="space-y-1">
                  {filteredRoles.map((role) => {
                    const active = role === effectiveRole
                    const roleLeaseCount = leases.filter(
                      (l) => l.role === role && !l.revoked,
                    ).length
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => onSelectRole(role)}
                        className={cn(
                          'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                          active
                            ? 'border-accent/45 bg-accent-soft text-accent'
                            : 'border-transparent bg-canvas/50 text-fg-muted hover:border-hairline hover:bg-surface-elevated hover:text-fg',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <KeyRound className="size-3.5 shrink-0" />
                          <span className="truncate font-mono font-medium">{role}</span>
                        </span>
                        {roleLeaseCount > 0 ? (
                          <Badge variant="success" className="font-mono text-[9px] tabular-nums">
                            {roleLeaseCount} live
                          </Badge>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Main Area: Role Details + Minted Leases */}
          <div className="space-y-5 lg:col-span-8">
            {!effectiveRole ? (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                  <Database className="mb-2 size-7 text-fg-subtle" />
                  <p className="text-sm font-medium text-fg">Select a database role</p>
                  <p className="mt-1 text-xs text-fg-muted">
                    Choose a role from the left panel to inspect SQL statements and generate
                    ephemeral credentials.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <>
                {/* Role Definition Card */}
                <Card>
                  <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
                    <div>
                      <div className="flex items-center gap-2">
                        <CardTitle className="font-mono text-base">{effectiveRole}</CardTitle>
                        {roleDetailQuery.data ? (
                          <Badge variant="secondary" className="font-mono">
                            <Server className="size-3" />
                            {roleDetailQuery.data.db_name}
                          </Badge>
                        ) : null}
                      </div>
                      <CardDescription className="mt-1 font-mono text-[11px]">
                        {cleanMount}/creds/{effectiveRole}
                      </CardDescription>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => void handleGenerateCreds()}
                      disabled={generating}
                    >
                      <Sparkles className="size-3.5" />
                      {generating ? 'Minting…' : 'Generate Dynamic Credentials'}
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {roleDetailQuery.isLoading ? (
                      <div className="space-y-3">
                        <Skeleton className="h-16 rounded-lg" />
                        <Skeleton className="h-24 rounded-lg" />
                      </div>
                    ) : roleDetailQuery.isError ? (
                      <div className="rounded-lg border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
                        {roleDetailQuery.error instanceof OpenBaoError &&
                        roleDetailQuery.error.isPermissionDenied
                          ? `Your token cannot read role config (${cleanMount}/roles/${effectiveRole}), but you can still attempt to generate credentials.`
                          : roleDetailQuery.error instanceof Error
                            ? roleDetailQuery.error.message
                            : 'Unable to load role details'}
                      </div>
                    ) : roleDetailQuery.data ? (
                      <>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
                            <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
                              Connection Name
                            </div>
                            <div className="mt-1 truncate font-mono text-xs font-semibold text-fg">
                              {roleDetailQuery.data.db_name}
                            </div>
                          </div>
                          <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
                            <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
                              Default TTL
                            </div>
                            <div className="mt-1 font-mono text-xs font-semibold text-fg tabular-nums">
                              {roleDetailQuery.data.default_ttl
                                ? formatDuration(roleDetailQuery.data.default_ttl)
                                : 'System default'}
                            </div>
                          </div>
                          <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
                            <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
                              Max TTL
                            </div>
                            <div className="mt-1 font-mono text-xs font-semibold text-fg tabular-nums">
                              {roleDetailQuery.data.max_ttl
                                ? formatDuration(roleDetailQuery.data.max_ttl)
                                : 'System max'}
                            </div>
                          </div>
                        </div>

                        <SqlStatementBlock
                          title="Creation Statements"
                          statements={roleDetailQuery.data.creation_statements}
                        />
                        <SqlStatementBlock
                          title="Revocation Statements"
                          statements={roleDetailQuery.data.revocation_statements}
                          emptyLabel="Uses plugin default revocation (DROP ROLE / REASSIGN OWNED)"
                        />
                      </>
                    ) : null}
                  </CardContent>
                </Card>

                {/* Minted Dynamic Leases */}
                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <Clock className="size-4 text-info" />
                        Minted Credential Leases ({leases.length})
                      </CardTitle>
                      <CardDescription>
                        Stored in memory for this session only — passwords are never persisted to
                        disk.
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {leases.length === 0 ? (
                      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-hairline py-10 text-center">
                        <Terminal className="mb-2 size-6 text-fg-subtle" />
                        <p className="text-xs font-medium text-fg">No credentials minted yet</p>
                        <p className="mt-1 max-w-sm text-[11px] text-fg-muted">
                          Click{' '}
                          <span className="font-medium text-fg">Generate Dynamic Credentials</span>{' '}
                          above to mint a fresh PostgreSQL user with a live countdown lease.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {leases.map((lease) => (
                          <MintedLeaseCard
                            key={lease.uid}
                            lease={lease}
                            nowMs={nowMs}
                            isRenewing={renewingLeaseId === lease.uid}
                            onRenew={() => void handleRenewLease(lease)}
                            onRequestRevoke={() => setRevokeTarget(lease)}
                            onDismiss={() => handleDismissLease(lease.uid)}
                          />
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Revoke Lease Confirmation */}
      <AlertDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-danger">
              <AlertTriangle className="size-4" />
              Revoke Database Lease?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This calls <code className="font-mono">PUT /v1/sys/leases/revoke</code> for{' '}
              <code className="font-mono text-fg">{revokeTarget?.username}</code> and immediately
              drops the ephemeral database role.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setRevokeTarget(null)} disabled={revoking}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleConfirmRevoke()}
              disabled={revoking}
            >
              {revoking ? 'Revoking…' : 'Revoke Lease'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function SqlStatementBlock({
  title,
  statements,
  emptyLabel = 'None configured',
}: {
  title: string
  statements: string[]
  emptyLabel?: string
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold tracking-wider text-fg-subtle uppercase">
        {title}
      </div>
      {statements.length === 0 ? (
        <div className="rounded-lg border border-hairline bg-canvas/50 px-3 py-2 text-xs text-fg-subtle">
          {emptyLabel}
        </div>
      ) : (
        <pre className="overflow-x-auto rounded-lg border border-hairline bg-canvas px-3 py-2.5 font-mono text-[11px] leading-relaxed text-fg whitespace-pre-wrap">
          {statements.join('\n')}
        </pre>
      )}
    </div>
  )
}

function MintedLeaseCard({
  lease,
  nowMs,
  isRenewing,
  onRenew,
  onRequestRevoke,
  onDismiss,
}: {
  lease: MintedDbLease
  nowMs: number
  isRenewing: boolean
  onRenew: () => void
  onRequestRevoke: () => void
  onDismiss: () => void
}) {
  const [copiedKey, setCopiedKey] = useState<'user' | 'lease' | 'dsn' | null>(null)
  const [dsnEndpoint, setDsnEndpoint] = useState(
    import.meta.env.DEV ? 'localhost:5439/appdb' : 'db-host.internal:5432/appdb',
  )

  const remainingSeconds = lease.revoked
    ? 0
    : Math.max(0, Math.ceil((lease.expiresAtMs - nowMs) / 1000))
  const isExpired = !lease.revoked && remainingSeconds <= 0
  const isInactive = lease.revoked || isExpired
  const ttlRatio =
    !isInactive && lease.initialDuration > 0
      ? Math.min(100, Math.max(0, Math.round((remainingSeconds / lease.initialDuration) * 100)))
      : 0

  const cleanEndpoint = dsnEndpoint.trim() || 'db-host.internal:5432/appdb'
  const dsn = `postgresql://${encodeURIComponent(lease.username)}:${encodeURIComponent(lease.password)}@${cleanEndpoint}`

  async function copyText(value: string, key: 'user' | 'lease' | 'dsn', label: string) {
    const ok = await copyToClipboard(value)
    if (!ok) {
      toast.error('Clipboard access denied by browser')
      return
    }
    setCopiedKey(key)
    toast.success(`Copied ${label}`)
    window.setTimeout(() => setCopiedKey(null), 1600)
  }

  return (
    <div
      className={cn(
        'space-y-3.5 rounded-xl border p-4 transition-colors',
        isInactive
          ? 'border-hairline bg-canvas/40 opacity-80'
          : 'border-hairline-strong bg-canvas/70',
      )}
    >
      {/* Top Row: Role, Live TTL, Lease Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default" className="font-mono">
              {lease.role}
            </Badge>
            {lease.revoked ? (
              <Badge variant="danger">Revoked</Badge>
            ) : isExpired ? (
              <Badge variant="danger">Expired</Badge>
            ) : (
              <Badge
                variant={remainingSeconds <= 60 ? 'warning' : 'success'}
                className="font-mono tabular-nums"
              >
                <Clock className="size-3" />
                {formatDuration(remainingSeconds)} left
              </Badge>
            )}
            {lease.renewable && !isInactive ? (
              <Badge variant="outline" className="text-[10px]">
                Renewable
              </Badge>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-fg-subtle">
            <span className="truncate">Lease: {lease.leaseId || '—'}</span>
            {lease.leaseId ? (
              <button
                type="button"
                onClick={() => void copyText(lease.leaseId, 'lease', 'lease ID')}
                className="cursor-pointer text-fg-muted hover:text-fg"
                aria-label="Copy lease ID"
              >
                {copiedKey === 'lease' ? (
                  <Check className="size-3 text-success" />
                ) : (
                  <Copy className="size-3" />
                )}
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="xs"
            variant="secondary"
            disabled={!lease.renewable || isInactive || isRenewing || !lease.leaseId}
            onClick={onRenew}
          >
            <RefreshCw className={cn('size-3', isRenewing && 'animate-spin')} />
            {isRenewing ? 'Renewing…' : 'Renew Lease'}
          </Button>
          <Button
            size="xs"
            variant="destructive"
            disabled={isInactive || !lease.leaseId}
            onClick={onRequestRevoke}
          >
            <Ban className="size-3" />
            Revoke Lease
          </Button>
          {isInactive ? (
            <Button
              size="icon-sm"
              variant="ghost"
              className="size-6.5"
              onClick={onDismiss}
              aria-label="Dismiss lease card"
            >
              <X className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      {/* TTL Progress Bar */}
      {!isInactive ? (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-500',
              remainingSeconds <= 60 ? 'bg-warning' : 'bg-accent',
            )}
            style={{ width: `${ttlRatio}%` }}
          />
        </div>
      ) : null}

      {/* Username Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface/60 px-3 py-2">
        <div className="min-w-0">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Ephemeral Username
          </div>
          <code className="block truncate font-mono text-xs text-fg">{lease.username}</code>
        </div>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => void copyText(lease.username, 'user', 'username')}
        >
          {copiedKey === 'user' ? (
            <Check className="size-3.5 text-success" />
          ) : (
            <Copy className="size-3.5" />
          )}
          <span>{copiedKey === 'user' ? 'Copied' : 'Copy'}</span>
        </Button>
      </div>

      {/* Masked Password */}
      <CodeBlock value={lease.password} label="password" masked />

      {/* Copyable PostgreSQL DSN Snippet */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-fg-muted">PostgreSQL Connection DSN</span>
          <div className="flex items-center gap-1.5">
            <Input
              value={dsnEndpoint}
              onChange={(e) => setDsnEndpoint(e.target.value)}
              aria-label="Database host, port, and database name"
              className="h-6.5 w-48 font-mono text-[11px]"
              placeholder="host:5432/dbname"
            />
            <Button
              size="xs"
              variant="outline"
              onClick={() => void copyText(dsn, 'dsn', 'PostgreSQL DSN')}
            >
              {copiedKey === 'dsn' ? (
                <Check className="size-3 text-success" />
              ) : (
                <Copy className="size-3" />
              )}
              <span>{copiedKey === 'dsn' ? 'Copied DSN' : 'Copy DSN'}</span>
            </Button>
          </div>
        </div>
        <CodeBlock value={dsn} label="postgresql DSN" masked />
      </div>
    </div>
  )
}
