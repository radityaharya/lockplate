import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { keepPreviousData, useQuery, useQueryClient, useQueries } from '@tanstack/react-query'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileBadge,
  KeyRound,
  Search,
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
import {
  Page,
  PageHeader,
  PageTabsList,
  PageTabsTrigger,
  PageTabsPanel,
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
import { Tabs } from '@/components/ui/tabs'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { PkiCertRecord, PkiIssuedCert, PkiRole } from '@/lib/openbao/schemas'
import { cn, copyToClipboard, formatDuration, normalizeMountPath } from '@/lib/utils'

export type PkiTab = 'certs' | 'issue' | 'roles' | 'ca'

export interface PkiViewProps {
  mount: string
  activeTab: PkiTab
  selectedRole?: string
  selectedSerial?: string
  onSearchChange: (next: { tab?: PkiTab; role?: string; serial?: string }) => void
}

const issueCertSchema = z.object({
  common_name: z.string().trim().min(1, 'Common name is required'),
  alt_names: z.string(),
  ip_sans: z.string(),
  ttl: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^\d+(s|m|h|d)?$/.test(v),
      'Use a duration such as 24h, 72h, or 30m',
    ),
})

function formatFieldError(err: unknown): string {
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

function isPkiTab(value: unknown): value is PkiTab {
  return value === 'certs' || value === 'issue' || value === 'roles' || value === 'ca'
}

function formatTtlValue(ttl: number | string | undefined): string {
  if (ttl === undefined || ttl === null || ttl === '') return 'Default'
  if (typeof ttl === 'number') {
    if (ttl <= 0) return 'Default'
    // formatDuration emits a trailing zero unit ("7d 0h"); drop it for TTLs.
    return formatDuration(ttl).replace(/ 0[smhd]$/, '')
  }
  return ttl
}

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/x-pem-file;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function yesNo(value: boolean | undefined): string {
  return value ? 'Yes' : 'No'
}

/* ---------------------------------------------------------- PEM/DER parse */

/**
 * Minimal X.509 reader for the fields the certificates table needs:
 * subject CN and notAfter. The stored-cert API returns only the PEM, so
 * these are read straight from the DER structure.
 */
interface DerElement {
  tag: number
  start: number
  contentStart: number
  end: number
}

function readDerElement(bytes: Uint8Array, offset: number): DerElement | null {
  if (offset + 2 > bytes.length) return null
  const tag = bytes[offset]
  const lengthByte = bytes[offset + 1]
  if (tag === undefined || lengthByte === undefined) return null
  let length = lengthByte
  let headerLen = 2
  if (length & 0x80) {
    const count = length & 0x7f
    if (count === 0 || offset + 2 + count > bytes.length) return null
    length = 0
    for (let i = 0; i < count; i++) {
      const byte = bytes[offset + 2 + i]
      if (byte === undefined) return null
      length = (length << 8) | byte
    }
    headerLen = 2 + count
  }
  const contentStart = offset + headerLen
  const end = contentStart + length
  if (end > bytes.length) return null
  return { tag, start: offset, contentStart, end }
}

function parseDerTime(bytes: Uint8Array, element: DerElement): Date | null {
  const text = new TextDecoder().decode(bytes.subarray(element.contentStart, element.end))
  const match =
    element.tag === 0x17
      ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/.exec(text)
      : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/.exec(text)
  if (!match) return null
  const [, a, mo, d, h, mi, s] = match
  if (element.tag === 0x17) {
    const year = Number(a)
    return new Date(
      Date.UTC(
        year < 50 ? 2000 + year : 1900 + year,
        Number(mo) - 1,
        Number(d),
        Number(h),
        Number(mi),
        Number(s ?? 0),
      ),
    )
  }
  return new Date(
    Date.UTC(Number(a), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0)),
  )
}

function decodeDerString(bytes: Uint8Array, element: DerElement): string {
  const slice = bytes.subarray(element.contentStart, element.end)
  if (element.tag === 0x1e) {
    // BMPString (UTF-16BE)
    let out = ''
    for (let i = 0; i + 1 < slice.length; i += 2)
      out += String.fromCharCode(((slice[i] ?? 0) << 8) | (slice[i + 1] ?? 0))
    return out
  }
  return new TextDecoder().decode(slice)
}

function subjectCommonName(bytes: Uint8Array, subject: DerElement): string | undefined {
  let offset = subject.contentStart
  while (offset < subject.end) {
    const rdn = readDerElement(bytes, offset)
    if (!rdn) break
    offset = rdn.end
    if (rdn.tag !== 0x31) continue
    let inner = rdn.contentStart
    while (inner < rdn.end) {
      const atv = readDerElement(bytes, inner)
      if (!atv) break
      inner = atv.end
      if (atv.tag !== 0x30) continue
      const oid = readDerElement(bytes, atv.contentStart)
      if (!oid) continue
      const value = readDerElement(bytes, oid.end)
      if (!value) continue
      const oidBytes = bytes.subarray(oid.contentStart, oid.end)
      // CN OID 2.5.4.3 encodes as 55 04 03
      if (
        oidBytes.length === 3 &&
        oidBytes[0] === 0x55 &&
        oidBytes[1] === 0x04 &&
        oidBytes[2] === 0x03
      ) {
        return decodeDerString(bytes, value)
      }
    }
  }
  return undefined
}

export interface ParsedCertSummary {
  commonName?: string
  notAfter?: Date
}

export function parseCertPem(pem: string): ParsedCertSummary {
  const base64 = pem
    .replace(/-----BEGIN CERTIFICATE-----/, '')
    .replace(/-----END CERTIFICATE-----/, '')
    .replace(/\s+/g, '')
  let bytes: Uint8Array
  try {
    const binary = atob(base64)
    bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  } catch {
    return {}
  }

  const cert = readDerElement(bytes, 0)
  if (!cert || cert.tag !== 0x30) return {}
  const tbs = readDerElement(bytes, cert.contentStart)
  if (!tbs || tbs.tag !== 0x30) return {}

  let offset = tbs.contentStart
  let element = readDerElement(bytes, offset)
  if (!element) return {}
  if (element.tag === 0xa0) {
    // [0] version
    offset = element.end
    element = readDerElement(bytes, offset)
    if (!element) return {}
  }
  // serialNumber, signature, issuer
  for (let i = 0; i < 3; i++) {
    offset = element.end
    const next = readDerElement(bytes, offset)
    if (!next) return {}
    element = next
  }
  // validity { notBefore, notAfter }
  const validity = element
  const notBefore = readDerElement(bytes, validity.contentStart)
  const notAfterEl = notBefore ? readDerElement(bytes, notBefore.end) : null
  const notAfter = notAfterEl ? (parseDerTime(bytes, notAfterEl) ?? undefined) : undefined

  const subjectEl = notAfterEl ? readDerElement(bytes, notAfterEl.end) : null
  const commonName = subjectEl ? subjectCommonName(bytes, subjectEl) : undefined

  return { commonName, notAfter: notAfter ?? undefined }
}

/** Serials run ~59 chars; keep both ends visible so rows stay scannable. */
function middleTruncate(value: string, max = 24): string {
  if (value.length <= max) return value
  const head = Math.ceil((max - 1) / 2)
  const tail = max - 1 - head
  return `${value.slice(0, head)}…${value.slice(value.length - tail)}`
}

function relativeExpiry(notAfter: Date, nowMs: number): string {
  const diffMs = notAfter.getTime() - nowMs
  const absSeconds = Math.abs(Math.floor(diffMs / 1000))
  const days = Math.floor(absSeconds / 86400)
  const hours = Math.floor((absSeconds % 86400) / 3600)
  const label =
    days >= 365
      ? `${Math.floor(days / 365)}y`
      : days >= 30
        ? `${Math.floor(days / 30)}mo`
        : days >= 1
          ? `${days}d`
          : hours >= 1
            ? `${hours}h`
            : `${Math.max(0, Math.floor(absSeconds / 60))}m`
  return diffMs < 0 ? `Expired ${label} ago` : `Expires in ${label}`
}

function expiryTone(notAfter: Date, nowMs: number): string {
  const diffMs = notAfter.getTime() - nowMs
  // Red only when expiry (or time already) is under an hour away; amber
  // for the final day. Everything further out stays muted.
  if (diffMs < 60 * 60 * 1000) return 'text-danger'
  if (diffMs < 24 * 60 * 60 * 1000) return 'text-warning'
  return 'text-fg-muted'
}

/* ------------------------------------------------------------------- view */

export function PkiView({
  mount,
  activeTab,
  selectedRole,
  selectedSerial,
  onSearchChange,
}: PkiViewProps) {
  const cleanMount = normalizeMountPath(mount)

  return (
    <Page>
      <PageHeader context={`${cleanMount} /`} title="PKI" />
      <Tabs
        value={activeTab}
        onValueChange={(next) => {
          if (isPkiTab(next))
            onSearchChange({ tab: next, role: selectedRole, serial: selectedSerial })
        }}
      >
        <PageTabsList>
          <PageTabsTrigger value="certs">Certificates</PageTabsTrigger>
          <PageTabsTrigger value="issue">Issue</PageTabsTrigger>
          <PageTabsTrigger value="roles">Roles</PageTabsTrigger>
          <PageTabsTrigger value="ca">CA</PageTabsTrigger>
        </PageTabsList>

        <PageTabsPanel value="certs">
          <CertsTab
            mount={cleanMount}
            selectedSerial={selectedSerial}
            onSelectSerial={(serial) =>
              onSearchChange({ tab: 'certs', role: selectedRole, serial })
            }
          />
        </PageTabsPanel>

        <PageTabsPanel value="issue">
          <IssueTab
            mount={cleanMount}
            selectedRole={selectedRole}
            onSelectRole={(role) => onSearchChange({ tab: 'issue', role, serial: selectedSerial })}
            onInspectSerial={(serial) =>
              onSearchChange({ tab: 'certs', role: selectedRole, serial })
            }
          />
        </PageTabsPanel>

        <PageTabsPanel value="roles">
          <RolesTab
            mount={cleanMount}
            onIssueWithRole={(role) =>
              onSearchChange({ tab: 'issue', role, serial: selectedSerial })
            }
          />
        </PageTabsPanel>

        <PageTabsPanel value="ca">
          <CaTab mount={cleanMount} />
        </PageTabsPanel>
      </Tabs>
    </Page>
  )
}

/* ---------------------------------------------------------- certificates */

function CertsTab({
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

function CertRowFragmentKey({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

function CertExpanded({
  serial,
  record,
  summary,
  onRevoke,
}: {
  mount: string
  serial: string
  record?: PkiCertRecord
  summary?: ParsedCertSummary
  onRevoke: () => void
}) {
  const revoked = (record?.revocation_time ?? 0) > 0
  const revokedAt = record?.revocation_time_rfc3339
    ? new Date(record.revocation_time_rfc3339)
    : record && record.revocation_time > 0
      ? new Date(record.revocation_time * 1000)
      : undefined

  if (!record) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm text-fg-muted">
          <span className="font-mono text-xs break-all text-fg-subtle" title={serial}>
            {serial}
          </span>
          {summary?.commonName ? (
            <span className="ml-2 font-mono text-fg">{summary.commonName}</span>
          ) : null}
          {summary?.notAfter ? (
            <span className="ml-2">Expires {summary.notAfter.toLocaleString()}</span>
          ) : null}
          {revokedAt ? <span className="ml-2">Revoked {revokedAt.toLocaleString()}</span> : null}
          {record.issuer_id ? (
            <span className="ml-2 font-mono text-xs text-fg-subtle" title={record.issuer_id}>
              issuer {record.issuer_id.slice(0, 8)}…
            </span>
          ) : null}
        </p>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => downloadTextFile(`${serial.replace(/:/g, '-')}.crt`, record.certificate)}
          >
            <Download />
            Download .crt
          </Button>
          <Button size="sm" variant="destructive" disabled={revoked} onClick={onRevoke}>
            {revoked ? 'Revoked' : 'Revoke'}
          </Button>
        </div>
      </div>
      <CodeBlock
        value={record.certificate}
        label={`${serial}.crt`}
        maxHeightClass="max-h-[420px]"
      />
    </div>
  )
}

/* ------------------------------------------------------------------ issue */

function IssueTab({
  mount,
  selectedRole,
  onSelectRole,
  onInspectSerial,
}: {
  mount: string
  selectedRole?: string
  onSelectRole: (role: string) => void
  onInspectSerial: (serial: string) => void
}) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const rolesQuery = useQuery(baoQueries.pkiRoles(client, mount))
  const roles = useMemo(
    () => [...(rolesQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [rolesQuery.data],
  )
  const effectiveRole = selectedRole || roles[0] || ''

  const roleDetailQuery = useQuery({
    ...baoQueries.pkiRole(client, mount, effectiveRole),
    placeholderData: keepPreviousData,
  })

  const [issued, setIssued] = useState<{ cert: PkiIssuedCert; role: string; cn: string } | null>(
    null,
  )
  const [issueError, setIssueError] = useState<string | null>(null)
  const [copiedSerial, setCopiedSerial] = useState(false)

  const form = useForm({
    defaultValues: { common_name: '', alt_names: '', ip_sans: '', ttl: '' },
    validators: { onChange: issueCertSchema },
    onSubmit: async ({ value }) => {
      if (!effectiveRole) {
        setIssueError('Select a role first.')
        return
      }
      setIssueError(null)
      try {
        const cert = await client.issuePkiCert({
          mount,
          role: effectiveRole,
          commonName: value.common_name.trim(),
          altNames: value.alt_names.trim() || undefined,
          ipSans: value.ip_sans.trim() || undefined,
          ttl: value.ttl.trim() || undefined,
        })
        setIssued({ cert, role: effectiveRole, cn: value.common_name.trim() })
        await queryClient.invalidateQueries({ queryKey: baoQueryKeys.pkiCerts(mount) })
        toast.success(`Issued certificate for ${value.common_name.trim()}`)
      } catch (err) {
        setIssueError(err instanceof Error ? err.message : 'Failed to issue certificate')
      }
    },
  })

  async function handleCopySerial(serial: string) {
    if (!(await copyToClipboard(serial))) {
      toast.error('Clipboard access denied by browser')
      return
    }
    setCopiedSerial(true)
    window.setTimeout(() => setCopiedSerial(false), 1600)
  }

  const suggestedDomain = roleDetailQuery.data?.allowed_domains[0]
  const cnPlaceholder = suggestedDomain ? `service.${suggestedDomain}` : 'api.internal.local'
  const role = roleDetailQuery.data

  const caChainPem = useMemo(() => {
    if (!issued) return ''
    if (issued.cert.ca_chain && issued.cert.ca_chain.length > 0)
      return issued.cert.ca_chain.join('\n')
    return issued.cert.issuing_ca ?? ''
  }, [issued])

  const safeFileStem = issued
    ? issued.cn.replace(/[^a-zA-Z0-9._-]/g, '_') || issued.cert.serial_number.replace(/:/g, '-')
    : 'certificate'

  function downloadBundle() {
    if (!issued) return
    const parts = [issued.cert.certificate]
    if (issued.cert.private_key) parts.push(issued.cert.private_key)
    if (caChainPem) parts.push(caChainPem)
    downloadTextFile(`${safeFileStem}-bundle.pem`, parts.join('\n'))
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-2">
      <Section title="Issue certificate" className="min-w-0">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pki-role-select">Role</Label>
            {rolesQuery.isPending ? (
              <Skeleton className="h-8 w-full" />
            ) : rolesQuery.isError ? (
              <p className="text-sm text-danger" role="alert">
                {rolesQuery.error instanceof Error
                  ? rolesQuery.error.message
                  : 'Failed to list roles'}
              </p>
            ) : roles.length === 0 ? (
              <p className="text-sm text-warning">
                No roles under <span className="font-mono">{mount}/roles</span>. Create a role
                before issuing.
              </p>
            ) : (
              <Select
                value={effectiveRole}
                onValueChange={(v) => {
                  if (v) onSelectRole(v)
                }}
              >
                <SelectTrigger id="pki-role-select" className="font-mono">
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
            {role ? (
              <p className="text-xs text-fg-subtle">
                <span className="font-mono">{role.key_type || 'rsa'}</span>
                {' · '}
                {role.key_bits ?? 2048}-bit
                {' · max '}
                {formatTtlValue(role.max_ttl)}
                {role.allowed_domains.length > 0 ? (
                  <>
                    {' · '}
                    <span className="font-mono text-xs">
                      {role.allowed_domains
                        .map((d) => (role.allow_subdomains ? `*.${d}` : d))
                        .join(', ')}
                    </span>
                  </>
                ) : null}
              </p>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              e.stopPropagation()
              void form.handleSubmit()
            }}
            className="space-y-4"
          >
            <form.Field
              name="common_name"
              validators={{ onChange: issueCertSchema.shape.common_name }}
            >
              {(field) => {
                const err = field.state.meta.errors[0]
                return (
                  <div className="space-y-1.5">
                    <Label htmlFor="pki-cn">Common name</Label>
                    <Input
                      id="pki-cn"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder={cnPlaceholder}
                      className="font-mono"
                    />
                    {field.state.meta.isTouched && err ? (
                      <p className="text-xs text-danger">{formatFieldError(err)}</p>
                    ) : null}
                  </div>
                )
              }}
            </form.Field>

            <form.Field name="alt_names">
              {(field) => (
                <div className="space-y-1.5">
                  <Label htmlFor="pki-alt-names">
                    DNS SANs <span className="text-fg-subtle">(comma-separated, optional)</span>
                  </Label>
                  <Input
                    id="pki-alt-names"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="payments-1.internal.local, payments-2.internal.local"
                    className="font-mono"
                  />
                </div>
              )}
            </form.Field>

            <form.Field name="ip_sans">
              {(field) => (
                <div className="space-y-1.5">
                  <Label htmlFor="pki-ip-sans">
                    IP SANs <span className="text-fg-subtle">(comma-separated, optional)</span>
                  </Label>
                  <Input
                    id="pki-ip-sans"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="127.0.0.1, 10.0.0.12"
                    className="font-mono"
                  />
                </div>
              )}
            </form.Field>

            <form.Field name="ttl" validators={{ onChange: issueCertSchema.shape.ttl }}>
              {(field) => {
                const err = field.state.meta.errors[0]
                return (
                  <div className="space-y-1.5">
                    <Label htmlFor="pki-ttl">
                      TTL{' '}
                      <span className="text-fg-subtle">
                        (optional, role default {formatTtlValue(role?.ttl)})
                      </span>
                    </Label>
                    <Input
                      id="pki-ttl"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="72h"
                      className="font-mono"
                    />
                    {field.state.meta.isTouched && err ? (
                      <p className="text-xs text-danger">{formatFieldError(err)}</p>
                    ) : null}
                  </div>
                )
              }}
            </form.Field>

            {issueError ? (
              <p className="text-sm text-danger" role="alert">
                {issueError}
              </p>
            ) : null}

            <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
              {([isSubmitting, canSubmit]) => (
                <Button type="submit" disabled={!effectiveRole || !canSubmit || isSubmitting}>
                  {isSubmitting ? 'Issuing…' : 'Issue certificate'}
                </Button>
              )}
            </form.Subscribe>
          </form>
        </div>
      </Section>

      <Section title="Issued certificate" className="min-w-0">
        {!issued ? (
          <EmptyState
            icon={<FileBadge />}
            title="No certificate issued yet"
            description="The certificate, private key, and CA chain will appear here after issuing."
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0">
                <span className="truncate font-mono text-sm text-fg">{issued.cn}</span>
                <span className="ml-2 text-sm text-fg-muted">
                  via <span className="font-mono">{issued.role}</span>
                  {' · expires '}
                  {new Date(issued.cert.expiration * 1000).toLocaleString()}
                </span>
              </p>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={downloadBundle}>
                  <Download />
                  Download bundle
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onInspectSerial(issued.cert.serial_number)}
                >
                  View in certificates
                  <ArrowRight />
                </Button>
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-xs text-fg-muted">Serial number</p>
              <p className="flex items-center gap-2">
                <span className="min-w-0 font-mono text-sm break-all text-fg">
                  {issued.cert.serial_number}
                </span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => void handleCopySerial(issued.cert.serial_number)}
                  aria-label="Copy serial number"
                >
                  {copiedSerial ? <Check className="text-success" /> : <Copy />}
                </Button>
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-sm text-fg-muted">Certificate</p>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => downloadTextFile(`${safeFileStem}.crt`, issued.cert.certificate)}
                >
                  <Download />
                  .crt
                </Button>
              </div>
              <CodeBlock value={issued.cert.certificate} label={`${safeFileStem}.crt`} />
            </div>

            {issued.cert.private_key ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-fg-muted">
                    Private key{' '}
                    <span className="text-fg-subtle">(shown once, not stored by OpenBao)</span>
                  </p>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      downloadTextFile(`${safeFileStem}.key`, issued.cert.private_key ?? '')
                    }
                  >
                    <Download />
                    .key
                  </Button>
                </div>
                <CodeBlock value={issued.cert.private_key} label={`${safeFileStem}.key`} masked />
              </div>
            ) : null}

            {caChainPem ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-fg-muted">CA chain</p>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => downloadTextFile(`${safeFileStem}-ca-chain.pem`, caChainPem)}
                  >
                    <Download />
                    Chain
                  </Button>
                </div>
                <CodeBlock value={caChainPem} label="ca-chain.pem" />
              </div>
            ) : null}
          </div>
        )}
      </Section>
    </div>
  )
}

/* ------------------------------------------------------------------ roles */

function RolesTab({
  mount,
  onIssueWithRole,
}: {
  mount: string
  onIssueWithRole: (role: string) => void
}) {
  const client = useOpenBaoClient()
  const [expandedRole, setExpandedRole] = useState<string | undefined>(undefined)

  const rolesQuery = useQuery(baoQueries.pkiRoles(client, mount))
  const roles = useMemo(
    () => [...(rolesQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [rolesQuery.data],
  )

  const roleQueries = useQueries({
    queries: roles.map((name) => baoQueries.pkiRole(client, mount, name)),
  })
  const roleByName = useMemo(() => {
    const map = new Map<string, PkiRole>()
    roles.forEach((name, i) => {
      const data = roleQueries[i]?.data
      if (data) map.set(name, data)
    })
    return map
  }, [roles, roleQueries])

  if (rolesQuery.isPending) {
    return (
      <div className="overflow-x-auto">
        <TableShell className="min-w-[640px]">
          <Table>
            <THead>
              <Tr>
                <Th className="w-8" />
                <Th>Role</Th>
                <Th>Key</Th>
                <Th>Default TTL</Th>
                <Th>Max TTL</Th>
                <Th>Allowed domains</Th>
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
                    <Skeleton className="h-4 w-20" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-44" />
                  </Td>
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
          {rolesQuery.error instanceof Error ? rolesQuery.error.message : 'Failed to list roles'}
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
        icon={<KeyRound />}
        title="No roles"
        description="PKI roles constrain what can be issued. None are configured on this mount."
      />
    )
  }

  const effectiveExpanded = expandedRole && roles.includes(expandedRole) ? expandedRole : undefined

  return (
    <div className="overflow-x-auto">
      <TableShell className="min-w-[640px]">
        <Table>
          <THead>
            <Tr>
              <Th className="w-8" aria-label="Expand" />
              <Th>Role</Th>
              <Th>Key</Th>
              <Th>Default TTL</Th>
              <Th>Max TTL</Th>
              <Th>Allowed domains</Th>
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
                    <Td className="font-mono text-xs whitespace-nowrap text-fg-subtle">
                      {role ? `${role.key_type || 'rsa'} ${role.key_bits ?? 2048}` : '—'}
                    </Td>
                    <Td className="font-mono text-xs tabular-nums">
                      {role ? formatTtlValue(role.ttl) : '—'}
                    </Td>
                    <Td className="font-mono text-xs tabular-nums">
                      {role ? formatTtlValue(role.max_ttl) : '—'}
                    </Td>
                    <Td className="max-w-72 font-mono text-xs text-fg-subtle">
                      <span className="block truncate" title={role?.allowed_domains.join(', ')}>
                        {role && role.allowed_domains.length > 0
                          ? role.allowed_domains.join(', ')
                          : role?.allow_any_name
                            ? 'Any'
                            : '—'}
                      </span>
                    </Td>
                  </Tr>
                  {expanded ? (
                    <Tr className="bg-surface">
                      <Td colSpan={6} className="px-4 py-4">
                        {role ? (
                          <div className="space-y-3">
                            <PropertyList
                              columns={3}
                              items={[
                                { label: 'Key type', value: role.key_type || 'rsa', mono: true },
                                {
                                  label: 'Key bits',
                                  value: String(role.key_bits ?? 2048),
                                  mono: true,
                                },
                                {
                                  label: 'Default TTL',
                                  value: formatTtlValue(role.ttl),
                                  mono: true,
                                },
                                {
                                  label: 'Max TTL',
                                  value: formatTtlValue(role.max_ttl),
                                  mono: true,
                                },
                                {
                                  label: 'Allowed domains',
                                  value:
                                    role.allowed_domains.length > 0
                                      ? role.allowed_domains.join(', ')
                                      : role.allow_any_name
                                        ? 'Any'
                                        : '—',
                                  mono: true,
                                },
                                { label: 'Subdomains', value: yesNo(role.allow_subdomains) },
                                { label: 'Bare domains', value: yesNo(role.allow_bare_domains) },
                                { label: 'IP SANs', value: yesNo(role.allow_ip_sans) },
                                { label: 'Localhost', value: yesNo(role.allow_localhost) },
                                {
                                  label: 'Wildcards',
                                  value: yesNo(role.allow_wildcard_certificates),
                                },
                                { label: 'Any name', value: yesNo(role.allow_any_name) },
                              ]}
                            />
                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => onIssueWithRole(name)}
                              >
                                Issue with this role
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

/* --------------------------------------------------------------------- CA */

function CaTab({ mount }: { mount: string }) {
  const client = useOpenBaoClient()

  const issuerQuery = useQuery(baoQueries.pkiIssuer(client, mount))
  const crlQuery = useQuery({
    ...baoQueries.pkiCrl(client, mount),
    placeholderData: keepPreviousData,
  })

  if (issuerQuery.isPending) {
    return (
      <div className="space-y-4">
        <div className="grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-4 w-32" />
            </div>
          ))}
        </div>
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (issuerQuery.isError || !issuerQuery.data) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-danger" role="alert">
          {issuerQuery.error instanceof OpenBaoError && issuerQuery.error.isPermissionDenied
            ? `Permission denied reading the issuer. Check this token’s policies.`
            : issuerQuery.error instanceof Error
              ? issuerQuery.error.message
              : 'Failed to read issuer'}
        </p>
        <Button variant="secondary" size="sm" onClick={() => void issuerQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  const issuer = issuerQuery.data
  const summary = parseCertPem(issuer.certificate)

  return (
    <div className="space-y-6">
      <Section title={issuer.issuer_name ?? 'Issuer'}>
        <PropertyList
          columns={3}
          items={[
            {
              label: 'Issuer ID',
              value: issuer.issuer_id ?? '—',
              mono: true,
            },
            { label: 'Common name', value: summary.commonName ?? '—', mono: true },
            {
              label: 'Expires',
              value: summary.notAfter ? summary.notAfter.toLocaleDateString() : '—',
              mono: true,
            },
            { label: 'Usage', value: issuer.usage ?? '—' },
            {
              label: 'CRL distribution points',
              value:
                issuer.crl_distribution_points && issuer.crl_distribution_points.length > 0
                  ? issuer.crl_distribution_points.join(', ')
                  : '—',
              mono: true,
            },
            {
              label: 'OCSP servers',
              value:
                issuer.ocsp_servers && issuer.ocsp_servers.length > 0
                  ? issuer.ocsp_servers.join(', ')
                  : '—',
              mono: true,
            },
          ]}
        />
      </Section>

      <Section
        title="CA certificate"
        actions={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => downloadTextFile('ca.crt', issuer.certificate)}
          >
            <Download />
            Download .crt
          </Button>
        }
      >
        <CodeBlock value={issuer.certificate} label="ca.crt" maxHeightClass="max-h-64" />
      </Section>

      <Section
        title="CRL"
        description={
          <>
            Served at <span className="font-mono">{mount}/crl/pem</span>
          </>
        }
        actions={
          crlQuery.data ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => downloadTextFile('crl.pem', crlQuery.data)}
            >
              <Download />
              Download CRL
            </Button>
          ) : undefined
        }
      >
        {crlQuery.isPending ? (
          <Skeleton className="h-32 w-full" />
        ) : crlQuery.isError ? (
          <p className="text-sm text-danger" role="alert">
            {crlQuery.error instanceof Error ? crlQuery.error.message : 'Failed to load CRL'}
          </p>
        ) : crlQuery.data ? (
          <CodeBlock value={crlQuery.data} label="crl.pem" maxHeightClass="max-h-64" />
        ) : null}
      </Section>
    </div>
  )
}
