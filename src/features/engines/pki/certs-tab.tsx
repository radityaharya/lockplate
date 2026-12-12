import { useMemo, useState } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, FileBadge, Search } from 'lucide-react'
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
import { EmptyState, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { PkiCertRecord } from '@/lib/openbao/schemas'
import { cn } from '@/lib/utils'
import { CertExpanded } from './cert-detail'
import { expiryTone, middleTruncate, relativeExpiry } from './cert-display'
import { parseCertPem, type ParsedCertSummary } from './cert-parser'
export { CertExpanded } from './cert-detail'

export function CertsTab({
  mount,
  selectedSerial,
  onSelectSerial,
}: {
  mount: string
  selectedSerial?: string
  onSelectSerial: (serial?: string) => void
}) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const [serialFilter, setSerialFilter] = useState('')
  const [showExpired, setShowExpired] = useState(false)
  const [expandedSerial, setExpandedSerial] = useState<string | undefined>(selectedSerial)
  const [revokeSerial, setRevokeSerial] = useState<string | undefined>(undefined)
  const [revoking, setRevoking] = useState(false)

  const certsQuery = useQuery(baoQueries.pkiCerts(client, mount))
  const serials = useMemo(
    () => [...(certsQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [certsQuery.data],
  )

  const certQueries = useQueries({
    queries: serials.map((serial) => baoQueries.pkiCert(client, mount, serial)),
  })
  const recordBySerial = useMemo(() => {
    const map = new Map<string, PkiCertRecord>()
    serials.forEach((serial, i) => {
      const data = certQueries[i]?.data
      if (data) map.set(serial, data)
    })
    return map
  }, [serials, certQueries])

  const summaryBySerial = useMemo(() => {
    const map = new Map<string, ParsedCertSummary>()
    for (const [serial, record] of recordBySerial) map.set(serial, parseCertPem(record.certificate))
    return map
  }, [recordBySerial])

  const [nowMs] = useState(() => Date.now())

  const isExpired = (serial: string) => {
    const notAfter = summaryBySerial.get(serial)?.notAfter
    return notAfter !== undefined && notAfter.getTime() < nowMs
  }

  const filteredSerials = useMemo(() => {
    const q = serialFilter.trim().toLowerCase()
    if (!q) return serials
    return serials.filter((serial) => {
      if (serial.toLowerCase().includes(q)) return true
      const summary = summaryBySerial.get(serial)
      return summary?.commonName?.toLowerCase().includes(q) ?? false
    })
  }, [serials, serialFilter, summaryBySerial])

  const expiredFilteredCount = useMemo(
    () => filteredSerials.filter((serial) => isExpired(serial)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredSerials, summaryBySerial, nowMs],
  )
  // Soonest expiry first (unknown expiry last), so renewal-urgent certs lead.
  const byExpiry = (a: string, b: string) => {
    const ta = summaryBySerial.get(a)?.notAfter?.getTime()
    const tb = summaryBySerial.get(b)?.notAfter?.getTime()
    if (ta === undefined && tb === undefined) return a.localeCompare(b)
    if (ta === undefined) return 1
    if (tb === undefined) return -1
    return ta - tb || a.localeCompare(b)
  }
  const visibleSerials = (
    showExpired ? filteredSerials : filteredSerials.filter((serial) => !isExpired(serial))
  ).toSorted(byExpiry)
  const anyRevoked = [...recordBySerial.values()].some((record) => record.revocation_time > 0)
  const showStatus = anyRevoked || recordBySerial.size < serials.length
  const certColSpan = showStatus ? 5 : 4
  const effectiveExpanded =
    expandedSerial && serials.includes(expandedSerial) ? expandedSerial : undefined

  async function handleRevoke() {
    if (!revokeSerial || revoking) return
    setRevoking(true)
    try {
      await client.revokePkiCert(mount, revokeSerial)
      toast.success(`Revoked certificate ${revokeSerial}`)
      await queryClient.invalidateQueries({
        queryKey: baoQueryKeys.pkiCert(mount, revokeSerial),
      })
      setRevokeSerial(undefined)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke certificate')
    } finally {
      setRevoking(false)
    }
  }

  if (certsQuery.isPending) {
    return (
      <div className="overflow-x-auto">
        <TableShell className="min-w-[640px]">
          <Table>
            <THead>
              <Tr>
                <Th>Serial</Th>
                <Th>Common name</Th>
                <Th>Expires</Th>
                <Th>Status</Th>
              </Tr>
            </THead>
            <tbody>
              {[0, 1, 2, 3, 4].map((i) => (
                <Tr key={i}>
                  <Td>
                    <Skeleton className="h-4 w-44" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-36" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-24" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-10" />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      </div>
    )
  }

  if (certsQuery.isError) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-danger" role="alert">
          {certsQuery.error instanceof OpenBaoError && certsQuery.error.isPermissionDenied
            ? `Permission denied listing ${mount}/certs. Check this token’s policies.`
            : certsQuery.error instanceof Error
              ? certsQuery.error.message
              : 'Failed to list certificates'}
        </p>
        <Button variant="secondary" size="sm" onClick={() => void certsQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  if (serials.length === 0) {
    return (
      <EmptyState
        icon={<FileBadge />}
        title="No certificates"
        description="Certificates issued by this mount will appear here."
      />
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {serials.length >= 8 ? (
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={serialFilter}
              onChange={(e) => setSerialFilter(e.target.value)}
              placeholder="Filter by serial or name"
              aria-label="Filter certificates"
              className="pl-8"
            />
          </div>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <Label htmlFor="pki-show-expired" className="cursor-pointer">
            Show expired
          </Label>
          {expiredFilteredCount > 0 ? (
            <span className="font-mono text-xs text-fg-subtle tabular-nums">
              {expiredFilteredCount}
            </span>
          ) : null}
          <Switch
            id="pki-show-expired"
            size="sm"
            checked={showExpired}
            onCheckedChange={(checked) => setShowExpired(Boolean(checked))}
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <TableShell className="min-w-[640px]">
          <Table>
            <THead>
              <Tr>
                <Th className="w-8" aria-label="Expand" />
                <Th className="w-60">Serial</Th>
                <Th>Common name</Th>
                <Th>Expires</Th>
                {showStatus ? <Th>Status</Th> : null}
              </Tr>
            </THead>
            <tbody>
              {filteredSerials.length === 0 ? (
                <Tr>
                  <Td colSpan={certColSpan} className="py-6 text-center text-sm text-fg-subtle">
                    No certificates match “{serialFilter.trim()}”
                  </Td>
                </Tr>
              ) : visibleSerials.length === 0 ? (
                <Tr>
                  <Td colSpan={certColSpan} className="py-6 text-center text-sm text-fg-subtle">
                    All {filteredSerials.length}{' '}
                    {filteredSerials.length === 1 ? 'certificate is' : 'certificates are'} expired.
                    Turn on “Show expired” to list them.
                  </Td>
                </Tr>
              ) : (
                visibleSerials.map((serial) => {
                  const record = recordBySerial.get(serial)
                  const summary = summaryBySerial.get(serial)
                  const revoked = (record?.revocation_time ?? 0) > 0
                  const expanded = serial === effectiveExpanded
                  const notAfter = summary?.notAfter
                  return (
                    <CertRowFragmentKey key={serial}>
                      <Tr
                        interactive={expanded ? false : true}
                        className={expanded ? 'bg-surface-hover' : undefined}
                      >
                        <Td className="pr-0">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-label={expanded ? `Collapse ${serial}` : `Expand ${serial}`}
                            onClick={() => {
                              const next = expanded ? undefined : serial
                              setExpandedSerial(next)
                              onSelectSerial(next)
                            }}
                            className="flex size-6 cursor-pointer items-center justify-center rounded-sm text-fg-subtle outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                          >
                            {expanded ? (
                              <ChevronDown className="size-4" />
                            ) : (
                              <ChevronRight className="size-4" />
                            )}
                          </button>
                        </Td>
                        <Td
                          className={cn(
                            'font-mono text-xs',
                            expanded ? 'break-all' : 'w-60 max-w-60',
                          )}
                          title={serial}
                        >
                          {expanded ? (
                            serial
                          ) : (
                            <span className="block truncate">{middleTruncate(serial)}</span>
                          )}
                        </Td>
                        <Td className="font-mono text-xs">
                          {record ? (
                            (summary?.commonName ?? '—')
                          ) : (
                            <Skeleton className="h-4 w-32" />
                          )}
                        </Td>
                        <Td>
                          {!record ? (
                            <Skeleton className="h-4 w-20" />
                          ) : notAfter ? (
                            <span
                              className={cn(
                                'text-xs whitespace-nowrap',
                                expiryTone(notAfter, nowMs),
                              )}
                              title={notAfter.toLocaleString()}
                            >
                              {relativeExpiry(notAfter, nowMs)}
                            </span>
                          ) : (
                            <span className="text-xs text-fg-subtle">—</span>
                          )}
                        </Td>
                        {showStatus ? (
                          <Td>
                            {record ? (
                              revoked ? (
                                <Badge variant="danger">Revoked</Badge>
                              ) : (
                                <span className="text-xs text-fg-subtle">—</span>
                              )
                            ) : (
                              <Skeleton className="h-4 w-10" />
                            )}
                          </Td>
                        ) : null}
                      </Tr>
                      {expanded ? (
                        <Tr className="bg-surface">
                          <Td colSpan={certColSpan} className="px-4 py-4">
                            <CertExpanded
                              mount={mount}
                              serial={serial}
                              record={record}
                              summary={summary}
                              onRevoke={() => setRevokeSerial(serial)}
                            />
                          </Td>
                        </Tr>
                      ) : null}
                    </CertRowFragmentKey>
                  )
                })
              )}
            </tbody>
          </Table>
        </TableShell>
      </div>

      <AlertDialog
        open={revokeSerial !== undefined}
        onOpenChange={(open) => {
          if (!open) setRevokeSerial(undefined)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke this certificate?</AlertDialogTitle>
            <AlertDialogDescription>
              Serial <span className="font-mono text-fg">{revokeSerial}</span> will be added to the
              CRL. Revocation cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              variant="outline"
              onClick={() => setRevokeSerial(undefined)}
              disabled={revoking}
            >
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void handleRevoke()} disabled={revoking}>
              {revoking ? 'Revoking…' : 'Revoke certificate'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export function CertRowFragmentKey({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
