import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Copy, RefreshCw } from 'lucide-react'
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
import { Skeleton } from '@/components/ui/skeleton'
import { PropertyList, Section } from '@/components/layout/page'
import { clearAuthSession, useOpenBaoClient, useTokenLease } from '@/features/auth/auth-store'
import { cn, formatDuration } from '@/lib/utils'
import { DeniedState, copyText, errorMessage } from './access-primitives'

/** Unambiguous ISO date, e.g. `2026-12-11` (never `12/11/2026`). */
function isoDateLabel(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Compact relative label that never falls back to a locale date. */
function relativeAgoLabel(date: Date): string {
  const elapsedSec = Math.round((Date.now() - date.getTime()) / 1000)
  const future = elapsedSec < 0
  const absSec = Math.abs(elapsedSec)
  if (absSec < 5) return 'just now'
  const wrap = (label: string) => (future ? `in ${label}` : `${label} ago`)
  if (absSec < 60) return wrap(`${absSec}s`)
  const absMin = Math.floor(absSec / 60)
  if (absMin < 60) return wrap(`${absMin}m`)
  const absHours = Math.floor(absMin / 60)
  if (absHours < 24) return wrap(`${absHours}h`)
  const absDays = Math.floor(absHours / 24)
  if (absDays < 30) return wrap(`${absDays}d`)
  if (absDays < 365) return wrap(`${Math.floor(absDays / 30)}mo`)
  return wrap(`${Math.floor(absDays / 365)}y`)
}

export function TokenTab({ onInspectPolicy }: { onInspectPolicy: (policy: string) => void }) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const { tokenInfo, isLoading, remainingSeconds, isRenewing, renewNow } = useTokenLease({
    tick: true,
  })
  const [copied, setCopied] = useState(false)
  const [revokeOpen, setRevokeOpen] = useState(false)
  const [revoking, setRevoking] = useState(false)

  async function handleRevoke() {
    setRevoking(true)
    try {
      await client.revokeSelf()
      setRevokeOpen(false)
      clearAuthSession(queryClient)
      window.location.assign('/login')
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to revoke token'))
    } finally {
      setRevoking(false)
    }
  }

  if (!tokenInfo && isLoading) {
    return (
      <div className="rounded-lg border border-hairline px-4 py-3.5">
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-28" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (!tokenInfo) {
    return (
      <DeniedState
        title="Token details unavailable"
        description={
          <>
            This token cannot read <span className="font-mono">auth/token/lookup-self</span>. Sign
            in with a token that can, or check capabilities for that path.
          </>
        }
      />
    )
  }

  const createdDate = tokenInfo.creation_time > 0 ? new Date(tokenInfo.creation_time * 1000) : null
  const createdIso = createdDate ? createdDate.toISOString() : null
  const createdLabel = createdDate
    ? `${isoDateLabel(createdDate)} · ${relativeAgoLabel(createdDate)}`
    : '—'
  const ttlIsWords = remainingSeconds === null && !(tokenInfo.ttl > 0)
  const ttlLabel =
    remainingSeconds !== null
      ? formatDuration(remainingSeconds)
      : tokenInfo.ttl > 0
        ? formatDuration(tokenInfo.ttl)
        : 'No expiry'
  const expiresDate = tokenInfo.expire_time ? new Date(tokenInfo.expire_time) : null
  const metaEntries = Object.entries(tokenInfo.meta ?? {})
  const policiesLabel = tokenInfo.policies.length > 0 ? tokenInfo.policies.join(', ') : '—'

  return (
    <div className="flex flex-col gap-6">
      <PropertyList
        columns={3}
        items={[
          { label: 'Display name', value: tokenInfo.display_name || 'token' },
          {
            label: 'Accessor',
            mono: true,
            value: tokenInfo.accessor ? (
              <span className="inline-flex max-w-full items-center gap-1">
                <span className="truncate">{tokenInfo.accessor}</span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="size-6 shrink-0"
                  aria-label="Copy accessor"
                  onClick={() =>
                    void copyText(tokenInfo.accessor, () => {
                      setCopied(true)
                      window.setTimeout(() => setCopied(false), 1600)
                    })
                  }
                >
                  {copied ? (
                    <Check className="size-3.5 text-success" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                </Button>
              </span>
            ) : (
              '—'
            ),
          },
          {
            label: 'Policies',
            mono: true,
            value:
              tokenInfo.policies.length > 0 ? (
                <span title={policiesLabel} className="flex flex-wrap gap-x-2">
                  {tokenInfo.policies.map((policy) => (
                    <button
                      key={policy}
                      type="button"
                      onClick={() => onInspectPolicy(policy)}
                      className="cursor-pointer text-fg hover:text-accent hover:underline"
                    >
                      {policy}
                    </button>
                  ))}
                </span>
              ) : (
                '—'
              ),
          },
          {
            label: 'Created',
            value: <span title={createdIso ?? undefined}>{createdLabel}</span>,
          },
          { label: 'TTL remaining', value: ttlLabel, mono: !ttlIsWords },
          { label: 'Renewable', value: tokenInfo.renewable ? 'Yes' : 'No' },
          {
            label: 'Uses',
            mono: tokenInfo.num_uses !== 0,
            value: tokenInfo.num_uses === 0 ? 'Unlimited' : String(tokenInfo.num_uses),
          },
          { label: 'Entity ID', mono: true, value: tokenInfo.entity_id || '—' },
          { label: 'Auth path', mono: true, value: tokenInfo.path || '—' },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        {tokenInfo.renewable ? (
          <Button variant="secondary" disabled={isRenewing} onClick={() => void renewNow()}>
            <RefreshCw className={cn('size-3.5', isRenewing && 'animate-spin')} />
            {isRenewing ? 'Renewing…' : 'Renew'}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          className="-ml-3 text-danger hover:bg-danger/10 hover:text-danger"
          onClick={() => setRevokeOpen(true)}
        >
          Revoke this token
        </Button>
        {expiresDate ? (
          <span className="text-xs text-fg-subtle" title={expiresDate.toISOString()}>
            Expires {isoDateLabel(expiresDate)} · {relativeAgoLabel(expiresDate)}
          </span>
        ) : null}
      </div>

      {metaEntries.length > 0 ? (
        <Section title="Token metadata">
          <div className="divide-y divide-hairline rounded-lg border border-hairline bg-row">
            {metaEntries.map(([key, val]) => (
              <div key={key} className="flex h-9 items-center justify-between gap-4 px-3">
                <span className="font-mono text-sm text-fg-muted">{key}</span>
                <span className="truncate font-mono text-sm text-fg">{val}</span>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      <AlertDialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke this token?</AlertDialogTitle>
            <AlertDialogDescription>
              This revokes <span className="font-mono text-fg">{tokenInfo.display_name}</span> and
              anything issued from it, and signs you out. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setRevokeOpen(false)} disabled={revoking}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void handleRevoke()} disabled={revoking}>
              {revoking ? 'Revoking…' : 'Revoke token'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
