import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ban, ChevronDown, ChevronRight, KeyRound, RefreshCw } from 'lucide-react'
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
import {
  EmptyState,
  RowActions,
  Section,
  Table,
  TableShell,
  Td,
  Th,
  THead,
  Tr,
} from '@/components/layout/page'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries } from '@/lib/openbao/queries'
import { cn, formatDuration } from '@/lib/utils'
import { LeaseExpanded, TtlRemaining, leaseState, type MintedDbLease } from './lease-detail'
export { LeaseExpanded, TtlRemaining, leaseState } from './lease-detail'
export type { MintedDbLease } from './lease-detail'

export function CredentialsTab({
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

export function LeaseRowFragmentKey({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
