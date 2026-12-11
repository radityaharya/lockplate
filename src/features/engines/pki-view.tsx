import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileBadge,
  KeyRound,
  Search,
  Settings2,
  ShieldCheck,
  Stamp,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { PkiIssuedCert, PkiRole } from '@/lib/openbao/schemas'
import { cn, copyToClipboard, formatDuration, normalizeMountPath } from '@/lib/utils'

export type PkiTab = 'issue' | 'certs' | 'roles'

export interface PkiViewProps {
  mount: string
  activeTab: PkiTab
  selectedRole?: string
  selectedSerial?: string
  onSearchChange: (next: { tab?: PkiTab; role?: string; serial?: string }) => void
}

const issueCertSchema = z.object({
  common_name: z.string().trim().min(1, 'Common Name (CN) is required'),
  alt_names: z.string(),
  ip_sans: z.string(),
  ttl: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^\d+(s|m|h|d)?$/.test(v),
      'Use a Go duration such as 24h, 72h, 30m, or seconds',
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
  return value === 'issue' || value === 'certs' || value === 'roles'
}

function formatTtlValue(ttl: number | string | undefined): string {
  if (ttl === undefined || ttl === null || ttl === '') return 'default'
  if (typeof ttl === 'number') {
    return ttl <= 0 ? 'default' : formatDuration(ttl)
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

export function PkiView({
  mount,
  activeTab,
  selectedRole,
  selectedSerial,
  onSearchChange,
}: PkiViewProps) {
  const cleanMount = normalizeMountPath(mount)

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <Badge variant="warning">PKI Engine</Badge>
              <Badge variant="outline" className="font-mono text-[10px]">
                {cleanMount}/
              </Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg">
              PKI Certificate Authority
            </h1>
            <p className="mt-1 text-xs text-fg-muted">
              Issue short-lived X.509 leaf certificates, inspect issued chains &amp; revocation
              status, and audit PKI role constraints.
            </p>
          </div>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(next) => {
            if (isPkiTab(next)) {
              onSearchChange({ tab: next, role: selectedRole, serial: selectedSerial })
            }
          }}
        >
          <TabsList className="flex w-full flex-wrap sm:w-fit">
            <TabsTrigger value="issue">
              <Stamp className="size-3.5" />
              Issue Certificate
            </TabsTrigger>
            <TabsTrigger value="certs">
              <FileBadge className="size-3.5" />
              Issued Certificates
            </TabsTrigger>
            <TabsTrigger value="roles">
              <Settings2 className="size-3.5" />
              PKI Roles
            </TabsTrigger>
          </TabsList>

          <TabsContent value="issue">
            <IssueTab
              mount={cleanMount}
              selectedRole={selectedRole}
              onSelectRole={(role) =>
                onSearchChange({ tab: 'issue', role, serial: selectedSerial })
              }
              onInspectSerial={(serial) =>
                onSearchChange({ tab: 'certs', role: selectedRole, serial })
              }
            />
          </TabsContent>

          <TabsContent value="certs">
            <CertsTab
              mount={cleanMount}
              selectedSerial={selectedSerial}
              onSelectSerial={(serial) =>
                onSearchChange({ tab: 'certs', role: selectedRole, serial })
              }
            />
          </TabsContent>

          <TabsContent value="roles">
            <RolesTab
              mount={cleanMount}
              selectedRole={selectedRole}
              onSelectRole={(role) =>
                onSearchChange({ tab: 'roles', role, serial: selectedSerial })
              }
              onIssueWithRole={(role) =>
                onSearchChange({ tab: 'issue', role, serial: selectedSerial })
              }
            />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab 1: Issue Certificate
// ---------------------------------------------------------------------------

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
    enabled: Boolean(effectiveRole),
  })

  const [issued, setIssued] = useState<{ cert: PkiIssuedCert; role: string; cn: string } | null>(
    null,
  )
  const [issueError, setIssueError] = useState<string | null>(null)
  const [copiedSerial, setCopiedSerial] = useState(false)

  const form = useForm({
    defaultValues: {
      common_name: '',
      alt_names: '',
      ip_sans: '',
      ttl: '',
    },
    validators: {
      onChange: issueCertSchema,
    },
    onSubmit: async ({ value }) => {
      if (!effectiveRole) {
        toast.error('Select a PKI role first')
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
        const msg = err instanceof Error ? err.message : 'Failed to issue certificate'
        setIssueError(msg)
        toast.error(msg)
      }
    },
  })

  async function handleCopySerial(serial: string) {
    const ok = await copyToClipboard(serial)
    if (!ok) {
      toast.error('Clipboard access denied by browser')
      return
    }
    setCopiedSerial(true)
    toast.success('Copied serial number')
    window.setTimeout(() => setCopiedSerial(false), 1600)
  }

  const suggestedDomain = roleDetailQuery.data?.allowed_domains[0]
  const cnPlaceholder = suggestedDomain ? `service.${suggestedDomain}` : 'api.internal.local'

  const caChainPem = useMemo(() => {
    if (!issued) return ''
    if (issued.cert.ca_chain && issued.cert.ca_chain.length > 0) {
      return issued.cert.ca_chain.join('\n')
    }
    return issued.cert.issuing_ca ?? ''
  }, [issued])

  const safeFileStem = issued
    ? issued.cn.replace(/[^a-zA-Z0-9._-]/g, '_') || issued.cert.serial_number.replace(/:/g, '-')
    : 'certificate'

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Issuance Form */}
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Stamp className="size-4 text-env-staging" />
            Issue Leaf Certificate
          </CardTitle>
          <CardDescription>
            Generates a new keypair &amp; X.509 certificate via{' '}
            <code className="font-mono">POST /{mount}/issue/&lt;role&gt;</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Role Picker */}
          <div className="space-y-1.5">
            <Label htmlFor="pki-role-select">PKI Role</Label>
            {rolesQuery.isLoading ? (
              <Skeleton className="h-9 w-full rounded-lg" />
            ) : roles.length === 0 ? (
              <div className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-warning">
                No PKI roles found under <code className="font-mono">{mount}/roles</code>.
              </div>
            ) : (
              <Select
                value={effectiveRole}
                onValueChange={(v) => {
                  if (v) onSelectRole(v)
                }}
              >
                <SelectTrigger id="pki-role-select" className="font-mono text-xs">
                  <SelectValue placeholder="Select role…" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r} className="font-mono text-xs">
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Role Constraints Summary */}
          {roleDetailQuery.data ? (
            <div className="rounded-lg border border-hairline bg-canvas/60 p-3 text-[11px] text-fg-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-fg">Role Policy</span>
                <span className="font-mono text-[10px] text-fg-subtle">
                  {roleDetailQuery.data.key_type || 'rsa'} · {roleDetailQuery.data.key_bits ?? 2048}
                  -bit · max {formatTtlValue(roleDetailQuery.data.max_ttl)}
                </span>
              </div>
              {roleDetailQuery.data.allowed_domains.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {roleDetailQuery.data.allowed_domains.map((domain) => (
                    <Badge key={domain} variant="outline" className="font-mono text-[10px]">
                      {roleDetailQuery.data.allow_subdomains ? `*.${domain}` : domain}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              e.stopPropagation()
              void form.handleSubmit()
            }}
            className="space-y-3.5"
          >
            <form.Field
              name="common_name"
              validators={{ onChange: issueCertSchema.shape.common_name }}
            >
              {(field) => {
                const err = field.state.meta.errors[0]
                return (
                  <div className="space-y-1.5">
                    <Label htmlFor="pki-cn">Common Name (CN)</Label>
                    <Input
                      id="pki-cn"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder={cnPlaceholder}
                      className="font-mono text-xs"
                    />
                    {field.state.meta.isTouched && err ? (
                      <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                    ) : null}
                  </div>
                )
              }}
            </form.Field>

            <form.Field name="alt_names" validators={{ onChange: issueCertSchema.shape.alt_names }}>
              {(field) => (
                <div className="space-y-1.5">
                  <Label htmlFor="pki-alt">
                    DNS SANs / Alt Names <span className="text-fg-subtle">(comma-separated)</span>
                  </Label>
                  <Input
                    id="pki-alt"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="payments-1.internal.local,payments-2.internal.local"
                    className="font-mono text-xs"
                  />
                </div>
              )}
            </form.Field>

            <form.Field name="ip_sans" validators={{ onChange: issueCertSchema.shape.ip_sans }}>
              {(field) => (
                <div className="space-y-1.5">
                  <Label htmlFor="pki-ips">
                    IP SANs <span className="text-fg-subtle">(comma-separated)</span>
                  </Label>
                  <Input
                    id="pki-ips"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="127.0.0.1,10.0.0.12"
                    className="font-mono text-xs"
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
                        (optional · role default {formatTtlValue(roleDetailQuery.data?.ttl)})
                      </span>
                    </Label>
                    <Input
                      id="pki-ttl"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="72h"
                      className="font-mono text-xs"
                    />
                    {field.state.meta.isTouched && err ? (
                      <p className="text-[11px] text-danger">{formatFieldError(err)}</p>
                    ) : null}
                  </div>
                )
              }}
            </form.Field>

            {issueError ? (
              <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
                {issueError}
              </div>
            ) : null}

            <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
              {([isSubmitting, canSubmit]) => (
                <Button
                  type="submit"
                  className="w-full"
                  disabled={!effectiveRole || !canSubmit || isSubmitting}
                >
                  <Stamp className="size-3.5" />
                  {isSubmitting ? 'Issuing Certificate…' : 'Issue Certificate'}
                </Button>
              )}
            </form.Subscribe>
          </form>
        </CardContent>
      </Card>

      {/* Issued Certificate Output */}
      <div className="lg:col-span-7">
        {!issued ? (
          <Card className="h-full">
            <CardContent className="flex h-full min-h-[360px] flex-col items-center justify-center py-14 text-center">
              <ShieldCheck className="mb-2.5 size-7 text-fg-subtle" />
              <p className="text-sm font-medium text-fg">Ready to Issue Certificate</p>
              <p className="mt-1 max-w-sm text-xs text-fg-muted">
                Issued PEM artifacts, masked private key, CA chain, serial number, and one-click
                downloads will appear here.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant="success">Issued</Badge>
                  <CardTitle className="font-mono text-sm">{issued.cn}</CardTitle>
                </div>
                <CardDescription className="mt-1">
                  Role: <code className="font-mono">{issued.role}</code>
                  {issued.cert.private_key_type
                    ? ` · Key: ${issued.cert.private_key_type.toUpperCase()}`
                    : ''}
                </CardDescription>
              </div>
              <Button
                size="xs"
                variant="outline"
                onClick={() => onInspectSerial(issued.cert.serial_number)}
              >
                Inspect Serial
                <ArrowRight className="size-3" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Serial & Expiration */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
                  <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
                    Serial Number
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-xs text-fg">
                      {issued.cert.serial_number}
                    </code>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="size-6 shrink-0"
                      onClick={() => void handleCopySerial(issued.cert.serial_number)}
                      aria-label="Copy serial number"
                    >
                      {copiedSerial ? (
                        <Check className="size-3 text-success" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </Button>
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
                  <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
                    Expires At
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-fg">
                    <Clock className="size-3.5 text-info" />
                    <span>{new Date(issued.cert.expiration * 1000).toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {/* Certificate PEM */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-fg">Certificate (PEM)</span>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => downloadTextFile(`${safeFileStem}.crt`, issued.cert.certificate)}
                  >
                    <Download className="size-3" />
                    Download .crt
                  </Button>
                </div>
                <CodeBlock
                  value={issued.cert.certificate}
                  label={`${safeFileStem}.crt`}
                  maxHeightClass="max-h-52"
                />
              </div>

              {/* Masked Private Key */}
              {issued.cert.private_key ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-fg">
                      <KeyRound className="size-3.5 text-warning" />
                      Private Key (Masked — save now, not stored by OpenBao)
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        downloadTextFile(`${safeFileStem}.key`, issued.cert.private_key ?? '')
                      }
                    >
                      <Download className="size-3" />
                      Download .key
                    </Button>
                  </div>
                  <CodeBlock
                    key={`key:${issued.cert.serial_number}`}
                    value={issued.cert.private_key}
                    label={`${safeFileStem}.key`}
                    masked
                    maxHeightClass="max-h-52"
                  />
                </div>
              ) : null}

              {/* Issuing CA / Chain */}
              {caChainPem ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-fg">Issuing CA / Chain</span>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => downloadTextFile(`${safeFileStem}-ca-chain.pem`, caChainPem)}
                    >
                      <Download className="size-3" />
                      Download Chain
                    </Button>
                  </div>
                  <CodeBlock value={caChainPem} label="ca-chain.pem" maxHeightClass="max-h-44" />
                </div>
              ) : null}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab 2: Issued Certificates Browser & Revocation
// ---------------------------------------------------------------------------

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
  const [revokeOpen, setRevokeOpen] = useState(false)
  const [revoking, setRevoking] = useState(false)

  const certsQuery = useQuery(baoQueries.pkiCerts(client, mount))
  const serials = useMemo(() => certsQuery.data ?? [], [certsQuery.data])

  const filteredSerials = useMemo(() => {
    const q = serialFilter.trim().toLowerCase()
    if (!q) return serials
    return serials.filter((s) => s.toLowerCase().includes(q))
  }, [serials, serialFilter])

  const effectiveSerial = selectedSerial || serials[0] || ''

  const certDetailQuery = useQuery({
    ...baoQueries.pkiCert(client, mount, effectiveSerial),
    enabled: Boolean(effectiveSerial),
  })

  const isRevoked = (certDetailQuery.data?.revocation_time ?? 0) > 0

  async function handleRevokeCert() {
    if (!effectiveSerial) return
    setRevoking(true)
    try {
      await client.revokePkiCert(mount, effectiveSerial)
      toast.success(`Revoked certificate ${effectiveSerial}`)
      await queryClient.invalidateQueries({
        queryKey: baoQueryKeys.pkiCert(mount, effectiveSerial),
      })
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.pkiCerts(mount) })
      setRevokeOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke certificate')
    } finally {
      setRevoking(false)
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left Serial List */}
      <Card className="lg:col-span-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileBadge className="size-4 text-env-staging" />
            Certificates ({serials.length})
          </CardTitle>
          <CardDescription>{mount}/certs</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={serialFilter}
              onChange={(e) => setSerialFilter(e.target.value)}
              placeholder="Filter by serial…"
              className="h-8 pl-8 font-mono text-xs"
            />
          </div>

          {certsQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-9 rounded-lg" />
              <Skeleton className="h-9 rounded-lg" />
              <Skeleton className="h-9 rounded-lg" />
            </div>
          ) : certsQuery.isError ? (
            <div className="rounded-lg border border-danger/35 bg-danger/10 p-3 text-xs text-danger">
              {certsQuery.error instanceof OpenBaoError && certsQuery.error.isPermissionDenied
                ? `Permission denied listing ${mount}/certs.`
                : certsQuery.error instanceof Error
                  ? certsQuery.error.message
                  : 'Failed to list certificates'}
            </div>
          ) : filteredSerials.length === 0 ? (
            <p className="py-6 text-center text-xs text-fg-subtle">No certificates found.</p>
          ) : (
            <div className="max-h-[480px] space-y-1 overflow-y-auto pr-0.5">
              {filteredSerials.map((serial) => {
                const active = serial === effectiveSerial
                return (
                  <button
                    key={serial}
                    type="button"
                    onClick={() => onSelectSerial(serial)}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left font-mono text-[11px] transition-colors',
                      active
                        ? 'border-accent/45 bg-accent-soft text-accent'
                        : 'border-transparent bg-canvas/50 text-fg-muted hover:border-hairline hover:bg-surface-elevated hover:text-fg',
                    )}
                  >
                    <FileBadge className="size-3.5 shrink-0" />
                    <span className="truncate">{serial}</span>
                  </button>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Right Certificate Detail */}
      <Card className="lg:col-span-8">
        {!effectiveSerial ? (
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <FileBadge className="mb-2 size-6 text-fg-subtle" />
            <p className="text-sm font-medium text-fg">Select a certificate serial</p>
            <p className="mt-1 text-xs text-fg-muted">
              Inspect PEM certificate contents and revocation status.
            </p>
          </CardContent>
        ) : (
          <>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="truncate font-mono text-sm">{effectiveSerial}</CardTitle>
                  {certDetailQuery.data ? (
                    isRevoked ? (
                      <Badge variant="danger">
                        <Ban className="size-3" />
                        Revoked
                      </Badge>
                    ) : (
                      <Badge variant="success">
                        <CheckCircle2 className="size-3" />
                        Active
                      </Badge>
                    )
                  ) : null}
                </div>
                <CardDescription className="mt-1 font-mono text-[11px]">
                  {mount}/cert/{effectiveSerial}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {certDetailQuery.data ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadTextFile(
                        `${effectiveSerial.replace(/:/g, '-')}.crt`,
                        certDetailQuery.data.certificate,
                      )
                    }
                  >
                    <Download className="size-3.5" />
                    Download .crt
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={isRevoked || certDetailQuery.isLoading || certDetailQuery.isError}
                  onClick={() => setRevokeOpen(true)}
                >
                  <Ban className="size-3.5" />
                  {isRevoked ? 'Revoked' : 'Revoke Certificate'}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {certDetailQuery.isLoading ? (
                <Skeleton className="h-64 rounded-lg" />
              ) : certDetailQuery.isError ? (
                <div className="rounded-xl border border-danger/35 bg-danger/10 px-4 py-3 text-xs text-danger">
                  {certDetailQuery.error instanceof Error
                    ? certDetailQuery.error.message
                    : 'Failed to load certificate'}
                </div>
              ) : certDetailQuery.data ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
                      <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
                        Revocation Status
                      </div>
                      <div className="mt-1 text-xs text-fg">
                        {isRevoked
                          ? `Revoked on ${
                              certDetailQuery.data.revocation_time_rfc3339
                                ? new Date(
                                    certDetailQuery.data.revocation_time_rfc3339,
                                  ).toLocaleString()
                                : new Date(
                                    certDetailQuery.data.revocation_time * 1000,
                                  ).toLocaleString()
                            }`
                          : 'Not revoked (valid on CRL)'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
                      <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
                        Issuer ID
                      </div>
                      <div className="mt-1 truncate font-mono text-xs text-fg">
                        {certDetailQuery.data.issuer_id || 'default'}
                      </div>
                    </div>
                  </div>

                  <CodeBlock
                    value={certDetailQuery.data.certificate}
                    label={`${effectiveSerial}.crt`}
                    maxHeightClass="max-h-[420px]"
                  />
                </>
              ) : null}
            </CardContent>
          </>
        )}
      </Card>

      {/* Revoke Certificate AlertDialog */}
      <AlertDialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-danger">
              <AlertTriangle className="size-4" />
              Revoke Certificate?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This calls <code className="font-mono">POST /v1/{mount}/revoke</code> for serial{' '}
              <code className="font-mono text-fg">{effectiveSerial}</code> and publishes it to the
              CRL. Revocation cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setRevokeOpen(false)} disabled={revoking}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleRevokeCert()}
              disabled={revoking}
            >
              {revoking ? 'Revoking…' : 'Revoke Certificate'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab 3: PKI Roles Inspector
// ---------------------------------------------------------------------------

function RolesTab({
  mount,
  selectedRole,
  onSelectRole,
  onIssueWithRole,
}: {
  mount: string
  selectedRole?: string
  onSelectRole: (role: string) => void
  onIssueWithRole: (role: string) => void
}) {
  const client = useOpenBaoClient()

  const rolesQuery = useQuery(baoQueries.pkiRoles(client, mount))
  const roles = useMemo(
    () => [...(rolesQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [rolesQuery.data],
  )
  const effectiveRole = selectedRole || roles[0] || ''

  const roleDetailQuery = useQuery({
    ...baoQueries.pkiRole(client, mount, effectiveRole),
    enabled: Boolean(effectiveRole),
  })

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className="lg:col-span-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings2 className="size-4 text-env-staging" />
            PKI Roles ({roles.length})
          </CardTitle>
          <CardDescription>{mount}/roles</CardDescription>
        </CardHeader>
        <CardContent>
          {rolesQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-9 rounded-lg" />
              <Skeleton className="h-9 rounded-lg" />
            </div>
          ) : rolesQuery.isError ? (
            <div className="rounded-lg border border-danger/35 bg-danger/10 p-3 text-xs text-danger">
              {rolesQuery.error instanceof Error
                ? rolesQuery.error.message
                : 'Failed to list roles'}
            </div>
          ) : roles.length === 0 ? (
            <p className="py-6 text-center text-xs text-fg-subtle">No PKI roles configured.</p>
          ) : (
            <div className="space-y-1">
              {roles.map((role) => {
                const active = role === effectiveRole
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
                    <span className="truncate font-mono font-medium">{role}</span>
                  </button>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-8">
        {!effectiveRole ? (
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Settings2 className="mb-2 size-6 text-fg-subtle" />
            <p className="text-sm font-medium text-fg">Select a PKI role</p>
            <p className="mt-1 text-xs text-fg-muted">
              Inspect allowed domains, subdomain rules, key algorithms, and TTL bounds.
            </p>
          </CardContent>
        ) : (
          <>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="font-mono text-base">{effectiveRole}</CardTitle>
                <CardDescription className="mt-0.5 font-mono text-[11px]">
                  {mount}/roles/{effectiveRole}
                </CardDescription>
              </div>
              <Button size="sm" onClick={() => onIssueWithRole(effectiveRole)}>
                <Stamp className="size-3.5" />
                Issue with Role
                <ArrowRight className="size-3.5" />
              </Button>
            </CardHeader>
            <CardContent>
              {roleDetailQuery.isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-20 rounded-lg" />
                  <Skeleton className="h-24 rounded-lg" />
                </div>
              ) : roleDetailQuery.isError ? (
                <div className="rounded-xl border border-danger/35 bg-danger/10 px-4 py-3 text-xs text-danger">
                  {roleDetailQuery.error instanceof Error
                    ? roleDetailQuery.error.message
                    : 'Failed to load PKI role details'}
                </div>
              ) : roleDetailQuery.data ? (
                <PkiRoleConstraints role={roleDetailQuery.data} />
              ) : null}
            </CardContent>
          </>
        )}
      </Card>
    </div>
  )
}

function PkiRoleConstraints({ role }: { role: PkiRole }) {
  const flags: Array<{ label: string; enabled: boolean | undefined }> = [
    { label: 'Allow Subdomains', enabled: role.allow_subdomains },
    { label: 'Allow Bare Domains', enabled: role.allow_bare_domains },
    { label: 'Allow IP SANs', enabled: role.allow_ip_sans },
    { label: 'Allow Localhost', enabled: role.allow_localhost },
    { label: 'Allow Wildcards', enabled: role.allow_wildcard_certificates },
    { label: 'Allow Any Name', enabled: role.allow_any_name },
  ]

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Key Type
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-fg uppercase">
            {role.key_type || 'rsa'}
          </div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Key Bits
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-fg tabular-nums">
            {role.key_bits ?? 2048}
          </div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Default TTL
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-fg tabular-nums">
            {formatTtlValue(role.ttl)}
          </div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
          <div className="text-[10px] font-medium tracking-wider text-fg-subtle uppercase">
            Max TTL
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-fg tabular-nums">
            {formatTtlValue(role.max_ttl)}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-2 text-[11px] font-semibold tracking-wider text-fg-subtle uppercase">
          Allowed Domains ({role.allowed_domains.length})
        </div>
        {role.allowed_domains.length === 0 ? (
          <p className="text-xs text-fg-subtle">
            {role.allow_any_name ? 'Any domain allowed' : 'No explicit allowed domains configured'}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {role.allowed_domains.map((domain) => (
              <Badge key={domain} variant="default" className="px-2.5 py-1 font-mono text-xs">
                {domain}
              </Badge>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="mb-2 text-[11px] font-semibold tracking-wider text-fg-subtle uppercase">
          Issuance Constraints
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {flags.map((flag) => (
            <div
              key={flag.label}
              className="flex items-center justify-between rounded-lg border border-hairline bg-canvas/50 px-3 py-2 text-xs"
            >
              <span className="text-fg-muted">{flag.label}</span>
              <Badge variant={flag.enabled ? 'success' : 'secondary'} className="text-[10px]">
                {flag.enabled ? 'Enabled' : 'Disabled'}
              </Badge>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
