import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueries } from '@tanstack/react-query'
import {
  ArrowRight,
  Ban,
  ChevronDown,
  ChevronRight,
  Database,
  KeyRound,
  RefreshCw,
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
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import {
  Page,
  PageHeader,
  PageTabsList,
  PageTabsTrigger,
  PageTabsPanel,
  Section,
  EmptyState,
  TableShell,
  Table,
  THead,
  Th,
  Tr,
  Td,
  RowActions,
} from '@/components/layout/page'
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
import { Tabs } from '@/components/ui/tabs'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries } from '@/lib/openbao/queries'
import type { DbRole } from '@/lib/openbao/schemas'
import { cn, formatDuration, normalizeMountPath } from '@/lib/utils'

export type DatabaseTab = 'roles' | 'credentials'

export interface DatabaseViewProps {
  mount: string
  activeTab: DatabaseTab
  selectedRole?: string
  onSearchChange: (next: { tab?: DatabaseTab; role?: string }) => void
}

function formatRoleTtl(seconds: number): string {
  // formatDuration emits a trailing zero unit ("1h 0m"); drop it for TTLs.
  return formatDuration(seconds).replace(/ 0[smhd]$/, '')
}

interface MintedDbLease {
  uid: string
  role: string
  leaseId: string
  username: string
  password: string
  renewable: boolean
  initialDuration: number
  expiresAtMs: number
  revoked: boolean
}

export function DatabaseView({
  mount,
  activeTab,
  selectedRole,
  onSearchChange,
}: DatabaseViewProps) {
  const cleanMount = normalizeMountPath(mount)

  return (
    <Page>
      <PageHeader context={`${cleanMount} /`} title="Database" />
      <Tabs
        value={activeTab}
        onValueChange={(next) => {
          if (next === 'roles' || next === 'credentials') {
            onSearchChange({ tab: next, role: selectedRole })
          }
        }}
      >
        <PageTabsList>
          <PageTabsTrigger value="roles">Roles</PageTabsTrigger>
          <PageTabsTrigger value="credentials">Credentials</PageTabsTrigger>
        </PageTabsList>

        <PageTabsPanel value="roles">
          <RolesTab
            mount={cleanMount}
            onGenerateCredentials={(role) => onSearchChange({ tab: 'credentials', role })}
          />
        </PageTabsPanel>

        <PageTabsPanel value="credentials">
          <CredentialsTab
            mount={cleanMount}
            selectedRole={selectedRole}
            onSelectRole={(role) => onSearchChange({ tab: 'credentials', role })}
          />
        </PageTabsPanel>
      </Tabs>
    </Page>
  )
}

/* ------------------------------------------------------------------ roles */

function RolesTab({
  mount,
  onGenerateCredentials,
}: {
  mount: string
  onGenerateCredentials: (role: string) => void
}) {
  const client = useOpenBaoClient()
  const [expandedRole, setExpandedRole] = useState<string | undefined>(undefined)

  const rolesQuery = useQuery(baoQueries.dbRoles(client, mount))
  const roles = useMemo(
    () => [...(rolesQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [rolesQuery.data],
  )

  const roleQueries = useQueries({
    queries: roles.map((name) => baoQueries.dbRole(client, mount, name)),
  })
  const roleByName = useMemo(() => {
    const map = new Map<string, DbRole>()
    roles.forEach((name, i) => {
      const data = roleQueries[i]?.data
      if (data) map.set(name, data)
    })
    return map
  }, [roles, roleQueries])

  if (rolesQuery.isPending) {
    return (
      <div className="overflow-x-auto">
        <TableShell className="min-w-[520px]">
          <Table>
            <THead>
              <Tr>
                <Th className="w-8" />
                <Th className="w-48">Role</Th>
                <Th className="w-44">Connection</Th>
                <Th className="w-32">Default TTL</Th>
                <Th className="w-32">Max TTL</Th>
                <Th className="w-36">Credentials</Th>
              </Tr>
            </THead>
            <tbody>
              {[0, 1].map((i) => (
                <Tr key={i}>
                  <Td />
                  <Td>
                    <Skeleton className="h-4 w-32" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-28" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td />
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      </div>
    )
  }

  if (rolesQuery.isError) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-danger" role="alert">
          {rolesQuery.error instanceof OpenBaoError && rolesQuery.error.isPermissionDenied
            ? `Permission denied listing ${mount}/roles. Check this token’s policies.`
            : rolesQuery.error instanceof Error
              ? rolesQuery.error.message
              : 'Failed to list database roles'}
        </p>
        <Button variant="secondary" size="sm" onClick={() => void rolesQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  if (roles.length === 0) {
    return (
      <EmptyState
        icon={<Database />}
        title="No database roles"
        description="Roles on this mount define the database users that can be generated."
      />
    )
  }

  const effectiveExpanded = expandedRole && roles.includes(expandedRole) ? expandedRole : undefined

  return (
    <div className="overflow-x-auto">
      <TableShell className="min-w-[520px]">
        <Table>
          <THead>
            <Tr>
              <Th className="w-8" aria-label="Expand" />
              <Th className="w-48">Role</Th>
              <Th className="w-44">Connection</Th>
              <Th className="w-32">Default TTL</Th>
              <Th className="w-32">Max TTL</Th>
              <Th className="w-36">Credentials</Th>
            </Tr>
          </THead>
          <tbody>
            {roles.map((name) => {
              const role = roleByName.get(name)
              const expanded = name === effectiveExpanded
              return (
                <RoleRowFragmentKey key={name}>
                  <Tr
                    interactive={expanded ? false : true}
                    className={expanded ? 'bg-surface-hover' : undefined}
                  >
                    <Td className="pr-0">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-label={expanded ? `Collapse ${name}` : `Expand ${name}`}
                        onClick={() => setExpandedRole(expanded ? undefined : name)}
                        className="flex size-6 cursor-pointer items-center justify-center rounded-sm text-fg-subtle outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        {expanded ? (
                          <ChevronDown className="size-4" />
                        ) : (
                          <ChevronRight className="size-4" />
                        )}
                      </button>
                    </Td>
                    <Td className="font-mono text-xs whitespace-nowrap">{name}</Td>
                    <Td className="font-mono text-xs whitespace-nowrap text-fg-muted">
                      {role?.db_name ?? '—'}
                    </Td>
                    <Td className="text-xs whitespace-nowrap tabular-nums">
                      {role ? (
                        role.default_ttl ? (
                          <span className="font-mono">{formatRoleTtl(role.default_ttl)}</span>
                        ) : (
                          <span className="text-fg-muted">System default</span>
                        )
                      ) : (
                        <span className="font-mono">—</span>
                      )}
                    </Td>
                    <Td className="text-xs whitespace-nowrap tabular-nums">
                      {role ? (
                        role.max_ttl ? (
                          <span className="font-mono">{formatRoleTtl(role.max_ttl)}</span>
                        ) : (
                          <span className="text-fg-muted">System max</span>
                        )
                      ) : (
                        <span className="font-mono">—</span>
                      )}
                    </Td>
                    <Td>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="-ml-2.5"
                        onClick={() => onGenerateCredentials(name)}
                        aria-label={`Generate credentials for ${name}`}
                      >
                        Generate
                        <ArrowRight />
                      </Button>
                    </Td>
                  </Tr>
                  {expanded ? (
                    <Tr className="bg-surface">
                      <Td colSpan={6} className="px-4 py-4">
                        {role ? (
                          <div className="space-y-4">
                            <StatementBlock
                              title="Creation statements"
                              statements={role.creation_statements}
                            />
                            <StatementBlock
                              title="Revocation statements"
                              statements={role.revocation_statements}
                              emptyLabel="Uses the plugin default revocation."
                            />
                            {role.renew_statements.length > 0 ? (
                              <StatementBlock
                                title="Renew statements"
                                statements={role.renew_statements}
                              />
                            ) : null}
                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => onGenerateCredentials(name)}
                              >
                                Generate credentials
                                <ArrowRight />
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <Skeleton className="h-24 w-full" />
                        )}
                      </Td>
                    </Tr>
                  ) : null}
                </RoleRowFragmentKey>
              )
            })}
          </tbody>
        </Table>
      </TableShell>
    </div>
  )
}

function RoleRowFragmentKey({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

function StatementBlock({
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
      <p className="text-sm text-fg-muted">{title}</p>
      {statements.length === 0 ? (
        <p className="text-sm text-fg-subtle">{emptyLabel}</p>
      ) : (
        <CodeBlock value={statements.join('\n')} label="sql" maxHeightClass="max-h-56" />
      )}
    </div>
  )
}

/* ------------------------------------------------------------- credentials */

function CredentialsTab({
  mount,
  selectedRole,
  onSelectRole,
}: {
  mount: string
  selectedRole?: string
  onSelectRole: (role: string) => void
}) {
  const client = useOpenBaoClient()

  const [generating, setGenerating] = useState(false)
  const [leases, setLeases] = useState<MintedDbLease[]>([])
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [renewingUid, setRenewingUid] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<MintedDbLease | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [expandedUid, setExpandedUid] = useState<string | undefined>(undefined)
  const [dsnEndpoint, setDsnEndpoint] = useState(
    import.meta.env.DEV ? 'localhost:5439/appdb' : 'db-host.internal:5432/appdb',
  )

  const rolesQuery = useQuery(baoQueries.dbRoles(client, mount))
  const roles = useMemo(
    () => [...(rolesQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [rolesQuery.data],
  )
  const effectiveRole = selectedRole || roles[0] || ''

  const hasActiveLeases = leases.some((l) => !l.revoked)
  useEffect(() => {
    if (!hasActiveLeases) return
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [hasActiveLeases])

  async function handleGenerate() {
    if (!effectiveRole || generating) return
    setGenerating(true)
    try {
      const creds = await client.generateDbCreds(mount, effectiveRole)
      const now = Date.now()
      const entry: MintedDbLease = {
        uid: `${creds.leaseId || effectiveRole}-${now}`,
        role: effectiveRole,
        leaseId: creds.leaseId,
        username: creds.username,
        password: creds.password,
        renewable: creds.renewable,
        initialDuration: creds.leaseDuration,
        expiresAtMs: now + creds.leaseDuration * 1000,
        revoked: false,
      }
      setNowMs(now)
      setLeases((prev) => [entry, ...prev])
      setExpandedUid(entry.uid)
      toast.success(`Generated credentials for “${effectiveRole}”`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate credentials')
    } finally {
      setGenerating(false)
    }
  }

  async function handleRenew(lease: MintedDbLease) {
    if (!lease.leaseId || renewingUid) return
    setRenewingUid(lease.uid)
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
                revoked: false,
              }
            : item,
        ),
      )
      toast.success(`Lease renewed for ${formatDuration(renewed.leaseDuration)}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to renew lease')
    } finally {
      setRenewingUid(null)
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget || revoking) return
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

  return (
    <div className="space-y-6">
      <Section>
        <div className="flex flex-wrap items-end gap-3">
          {/* No space-y: v4 puts margin-bottom on the trigger (Base UI's
              hidden input is the last child), dropping it 6px above bottom. */}
          <div className="w-56 [&>input]:hidden">
            <Label htmlFor="db-role-select" className="mb-1.5 block">
              Role
            </Label>
            {rolesQuery.isPending ? (
              <Skeleton className="h-8 w-full" />
            ) : roles.length === 0 ? (
              <p className="flex h-8 items-center text-sm text-fg-subtle">No roles</p>
            ) : (
              <Select value={effectiveRole} onValueChange={(v) => v && onSelectRole(v)}>
                <SelectTrigger id="db-role-select" className="h-8 font-mono">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r} className="font-mono">
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <Button
            className="h-8"
            onClick={() => void handleGenerate()}
            disabled={!effectiveRole || generating}
          >
            {generating ? 'Generating…' : 'Generate credentials'}
          </Button>
        </div>
        <p className="text-sm text-fg-subtle">
          Credentials are kept in memory for this session only.
        </p>
        {rolesQuery.isError ? (
          <p className="text-sm text-danger" role="alert">
            {rolesQuery.error instanceof Error
              ? rolesQuery.error.message
              : 'Failed to list database roles'}
          </p>
        ) : null}
      </Section>

      {leases.length === 0 ? (
        <EmptyState
          icon={<KeyRound />}
          title="No credentials generated"
          description="Generate credentials to create a short-lived database user for this session."
        />
      ) : (
        <div className="overflow-x-auto">
          <TableShell className="min-w-[560px]">
            <Table>
              <THead>
                <Tr>
                  <Th className="w-8" aria-label="Expand" />
                  <Th className="w-40">Role</Th>
                  <Th className="w-48">Username</Th>
                  <Th className="w-56">Lease ID</Th>
                  <Th className="w-32">TTL remaining</Th>
                  <Th className="w-36">
                    <span className="sr-only">Actions</span>
                  </Th>
                </Tr>
              </THead>
              <tbody>
                {leases.map((lease) => {
                  const expanded = lease.uid === expandedUid
                  const state = leaseState(lease, nowMs)
                  return (
                    <LeaseRowFragmentKey key={lease.uid}>
                      <Tr
                        interactive={expanded ? false : true}
                        className={expanded ? 'bg-surface-hover' : undefined}
                      >
                        <Td className="pr-0">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-label={
                              expanded ? `Collapse ${lease.username}` : `Expand ${lease.username}`
                            }
                            onClick={() => setExpandedUid(expanded ? undefined : lease.uid)}
                            className="flex size-6 cursor-pointer items-center justify-center rounded-sm text-fg-subtle outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                          >
                            {expanded ? (
                              <ChevronDown className="size-4" />
                            ) : (
                              <ChevronRight className="size-4" />
                            )}
                          </button>
                        </Td>
                        <Td className="font-mono text-xs whitespace-nowrap">{lease.role}</Td>
                        <Td className="font-mono text-xs">{lease.username}</Td>
                        <Td
                          className="max-w-56 font-mono text-xs text-fg-subtle"
                          title={lease.leaseId}
                        >
                          <span className="block truncate">{lease.leaseId || '—'}</span>
                        </Td>
                        <Td>
                          <TtlRemaining lease={lease} nowMs={nowMs} />
                        </Td>
                        <Td>
                          <RowActions>
                            {lease.renewable && state === 'active' ? (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={renewingUid === lease.uid}
                                onClick={() => void handleRenew(lease)}
                                aria-label={`Renew lease for ${lease.username}`}
                              >
                                <RefreshCw
                                  className={cn(renewingUid === lease.uid && 'animate-spin')}
                                />
                                Renew
                              </Button>
                            ) : null}
                            <Button
                              size="xs"
                              variant="ghost"
                              className="text-danger hover:text-danger"
                              disabled={state !== 'active' || !lease.leaseId}
                              onClick={() => setRevokeTarget(lease)}
                              aria-label={`Revoke lease for ${lease.username}`}
                            >
                              <Ban />
                              Revoke
                            </Button>
                          </RowActions>
                        </Td>
                      </Tr>
                      {expanded ? (
                        <Tr className="bg-surface">
                          <Td colSpan={6} className="px-4 py-4">
                            <LeaseExpanded
                              lease={lease}
                              nowMs={nowMs}
                              dsnEndpoint={dsnEndpoint}
                              onEndpointChange={setDsnEndpoint}
                              isRenewing={renewingUid === lease.uid}
                              onRenew={() => void handleRenew(lease)}
                              onRequestRevoke={() => setRevokeTarget(lease)}
                              onDismiss={() => {
                                setLeases((prev) => prev.filter((l) => l.uid !== lease.uid))
                                setExpandedUid(undefined)
                              }}
                            />
                          </Td>
                        </Tr>
                      ) : null}
                    </LeaseRowFragmentKey>
                  )
                })}
              </tbody>
            </Table>
          </TableShell>
        </div>
      )}

      <AlertDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke this lease?</AlertDialogTitle>
            <AlertDialogDescription>
              The database user <span className="font-mono text-fg">{revokeTarget?.username}</span>{' '}
              will be removed immediately. Revocation cannot be undone.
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
              {revoking ? 'Revoking…' : 'Revoke lease'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function LeaseRowFragmentKey({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

type LeaseState = 'active' | 'expired' | 'revoked'

function leaseState(lease: MintedDbLease, nowMs: number): LeaseState {
  if (lease.revoked) return 'revoked'
  if (nowMs >= lease.expiresAtMs) return 'expired'
  return 'active'
}

function TtlRemaining({ lease, nowMs }: { lease: MintedDbLease; nowMs: number }) {
  const state = leaseState(lease, nowMs)
  if (state === 'revoked') return <span className="text-xs text-danger">Revoked</span>
  if (state === 'expired') return <span className="text-xs text-danger">Expired</span>

  const remainingSeconds = Math.max(0, Math.ceil((lease.expiresAtMs - nowMs) / 1000))
  const ratio = lease.initialDuration > 0 ? remainingSeconds / lease.initialDuration : 1
  const tone = ratio < 0.05 ? 'text-danger' : ratio < 0.2 ? 'text-warning' : 'text-fg'
  return (
    <span className={cn('font-mono text-xs tabular-nums', tone)}>
      {formatDuration(remainingSeconds)}
    </span>
  )
}

function LeaseExpanded({
  lease,
  nowMs,
  dsnEndpoint,
  onEndpointChange,
  isRenewing,
  onRenew,
  onRequestRevoke,
  onDismiss,
}: {
  lease: MintedDbLease
  nowMs: number
  dsnEndpoint: string
  onEndpointChange: (value: string) => void
  isRenewing: boolean
  onRenew: () => void
  onRequestRevoke: () => void
  onDismiss: () => void
}) {
  const state = leaseState(lease, nowMs)
  const inactive = state !== 'active'
  const cleanEndpoint = dsnEndpoint.trim() || 'db-host.internal:5432/appdb'
  const dsn = `postgresql://${encodeURIComponent(lease.username)}:${encodeURIComponent(lease.password)}@${cleanEndpoint}`

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-fg-muted">
          <span className="font-mono text-fg">{lease.username}</span>
          <span className="ml-2">
            {state === 'revoked'
              ? 'Revoked'
              : state === 'expired'
                ? 'Expired'
                : lease.renewable
                  ? 'Renewable'
                  : 'Not renewable'}
          </span>
        </p>
        <div className="flex items-center gap-2">
          {lease.renewable && !inactive ? (
            <Button size="sm" variant="secondary" disabled={isRenewing} onClick={onRenew}>
              <RefreshCw className={cn(isRenewing && 'animate-spin')} />
              {isRenewing ? 'Renewing…' : 'Renew'}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="destructive"
            disabled={inactive || !lease.leaseId}
            onClick={onRequestRevoke}
          >
            <Ban />
            Revoke
          </Button>
          {inactive ? (
            <Button size="icon-sm" variant="ghost" onClick={onDismiss} aria-label="Remove lease">
              <X />
            </Button>
          ) : null}
        </div>
      </div>

      <CodeBlock value={lease.username} label="username" />
      <CodeBlock value={lease.password} label="password" masked />

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={`dsn-endpoint-${lease.uid}`}>PostgreSQL DSN</Label>
          <Input
            id={`dsn-endpoint-${lease.uid}`}
            value={dsnEndpoint}
            onChange={(e) => onEndpointChange(e.target.value)}
            aria-label="Database host, port, and database name"
            className="h-7 w-52 font-mono text-xs"
            placeholder="host:5432/dbname"
          />
        </div>
        <CodeBlock value={dsn} label="postgresql DSN" masked />
      </div>
    </div>
  )
}
