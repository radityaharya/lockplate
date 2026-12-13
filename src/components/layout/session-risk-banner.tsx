import { useMemo, useState } from 'react'
import { ShieldAlert, X } from 'lucide-react'
import { useAuthSession } from '@/features/auth/auth-store'
import { assessSessionRisks, type SessionRisk } from '@/features/auth/session-risk'
import { cn } from '@/lib/utils'

const DISMISS_KEY = 'lockplate:risk-dismissed'

function readDismissed(): string[] {
  try {
    const raw = window.sessionStorage.getItem(DISMISS_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function writeDismissed(ids: string[]): void {
  try {
    window.sessionStorage.setItem(DISMISS_KEY, JSON.stringify(ids))
  } catch {
    /* storage unavailable: the banner just returns on the next page load */
  }
}

/**
 * Persistent heads-up for sessions that undermine the deployment's security
 * (root or well-known tokens, plain-HTTP transport). Dismissal lasts for the
 * browser tab only, so it comes back on the next sign-in.
 */
export function SessionRiskBanner({
  tokenInfo,
}: {
  tokenInfo: Parameters<typeof assessSessionRisks>[0]['tokenInfo']
}) {
  const session = useAuthSession()
  const [dismissed, setDismissed] = useState<string[]>(readDismissed)

  const risks = useMemo(
    () =>
      assessSessionRisks({
        token: session?.token,
        tokenInfo,
        location: window.location,
      }).filter((risk) => !dismissed.includes(risk.id)),
    [session?.token, tokenInfo, dismissed],
  )

  if (risks.length === 0) return null

  const dismiss = (risk: SessionRisk) => {
    const next = [...dismissed, risk.id]
    setDismissed(next)
    writeDismissed(next)
  }

  return (
    <div role="region" aria-label="Security warnings" className="shrink-0">
      {risks.map((risk) => (
        <div
          key={risk.id}
          role="alert"
          data-risk={risk.id}
          className={cn(
            'flex items-start gap-3 border-b px-4 py-2 text-xs',
            risk.severity === 'critical'
              ? 'border-danger/35 bg-danger/10 text-danger'
              : 'border-warning/35 bg-warning/10 text-warning',
          )}
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1 leading-snug">
            <span className="font-medium">{risk.title}.</span>{' '}
            <span className="text-fg-muted">{risk.detail}</span>
          </p>
          <button
            type="button"
            aria-label={`Dismiss: ${risk.title}`}
            onClick={() => dismiss(risk)}
            className="rounded-sm p-0.5 outline-none hover:bg-fg/10 focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}
