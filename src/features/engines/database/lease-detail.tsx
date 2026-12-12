import { Ban, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn, formatDuration } from '@/lib/utils'

export interface MintedDbLease {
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

export type LeaseState = 'active' | 'expired' | 'revoked'

export function leaseState(lease: MintedDbLease, nowMs: number): LeaseState {
  if (lease.revoked) return 'revoked'
  if (nowMs >= lease.expiresAtMs) return 'expired'
  return 'active'
}

export function TtlRemaining({ lease, nowMs }: { lease: MintedDbLease; nowMs: number }) {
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

export function LeaseExpanded({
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
