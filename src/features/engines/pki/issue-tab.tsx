import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, Copy, Download, FileBadge } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { EmptyState, Section } from '@/components/layout/page'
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
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { PkiIssuedCert } from '@/lib/openbao/schemas'
import { copyToClipboard } from '@/lib/utils'
import { downloadTextFile, formatFieldError, formatTtlValue } from './shared'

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

export function IssueTab({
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
