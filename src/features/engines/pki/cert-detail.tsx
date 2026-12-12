import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { Skeleton } from '@/components/ui/skeleton'
import type { PkiCertRecord } from '@/lib/openbao/schemas'
import type { ParsedCertSummary } from './cert-parser'
import { downloadTextFile } from './shared'

export function CertExpanded({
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
