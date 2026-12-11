import { envDotClass } from '@/components/layout/page'
import { useMemo, useState } from 'react'
import { Eye, EyeOff, Loader2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Kbd } from '@/components/ui/kbd'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { cn, sortEnvironmentNames } from '@/lib/utils'
import {
  buildEnvSubPath,
  buildEnvWritePayload,
  countStagedChanges,
  isProductionEnv,
  type StagedChanges,
} from './matrix-builder'

export interface StagedChangesDockProps {
  mount: string
  app: string
  staged: StagedChanges
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  reviewOpen: boolean
  onReviewOpenChange: (open: boolean) => void
  onDiscardAll: () => void
  onDiscardEnv: (env: string) => void
  onRemoveStagedKey: (env: string, key: string) => void
  onEnvCommitted: (env: string) => Promise<void> | void
  onReloadLatest: (
    env: string,
  ) => Promise<{ secrets: Record<string, string>; version: number } | null>
}

interface CasConflictState {
  env: string
  localVersion: number
  message: string
}

function maskValue(value: string): string {
  if (value.length === 0) return '(empty)'
  return '•'.repeat(12)
}

function preview(value: string | undefined, revealed: boolean): string {
  if (value === undefined) return '—'
  if (!revealed) return maskValue(value)
  if (value === '') return '(empty)'
  return value.length > 160 ? `${value.slice(0, 160)}…` : value
}

export function StagedChangesDock({
  mount,
  app,
  staged,
  secretsByEnv,
  versionsByEnv,
  reviewOpen,
  onReviewOpenChange,
  onDiscardAll,
  onDiscardEnv,
  onRemoveStagedKey,
  onEnvCommitted,
  onReloadLatest,
}: StagedChangesDockProps) {
  const client = useOpenBaoClient()
  const [revealed, setRevealed] = useState(false)
  const [prodConfirmed, setProdConfirmed] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [committingEnv, setCommittingEnv] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<CasConflictState | null>(null)
  const [resolving, setResolving] = useState(false)

  const summary = useMemo(() => countStagedChanges(staged), [staged])
  const stagedEnvs = useMemo(
    () =>
      sortEnvironmentNames(
        Object.entries(staged)
          .filter(([, m]) => Object.keys(m).length > 0)
          .map(([env]) => env),
      ),
    [staged],
  )

  if (summary.totalEdits === 0 && !conflict) return null

  const closeReview = () => {
    setProdConfirmed(false)
    setError(null)
    onReviewOpenChange(false)
  }

  const commitAll = async () => {
    if (committing || stagedEnvs.length === 0) return
    if (summary.touchesProduction && !prodConfirmed) return
    setCommitting(true)
    setError(null)
    let committed = 0
    try {
      for (const env of stagedEnvs) {
        const envStaged = staged[env]
        if (!envStaged) continue
        setCommittingEnv(env)
        const currentVersion = versionsByEnv[env] ?? 0
        const payload = buildEnvWritePayload(secretsByEnv[env] ?? {}, envStaged)
        try {
          await client.writeKvSecret({
            mount,
            path: buildEnvSubPath(app, env),
            data: payload,
            cas: currentVersion,
          })
          committed += 1
          await onEnvCommitted(env)
        } catch (err) {
          if (err instanceof OpenBaoError && err.isCasConflict) {
            setConflict({
              env,
              localVersion: currentVersion,
              message: err.errors.join('; ') || 'Version changed since you loaded it.',
            })
            return
          }
          const msg = err instanceof Error ? err.message : `Failed to commit ${env}`
          setError(msg)
          toast.error(`Commit failed in ${env}: ${msg}`)
          return
        }
      }
      if (committed > 0) {
        toast.success(
          `Committed to ${committed} ${committed === 1 ? 'environment' : 'environments'}`,
        )
        closeReview()
      }
    } finally {
      setCommitting(false)
      setCommittingEnv(null)
    }
  }

  const reloadAndReapply = async () => {
    if (!conflict || resolving) return
    setResolving(true)
    try {
      const envStaged = staged[conflict.env]
      const latest = await onReloadLatest(conflict.env)
      if (!latest || !envStaged) {
        toast.error(`Could not reload ${conflict.env}`)
        return
      }
      await client.writeKvSecret({
        mount,
        path: buildEnvSubPath(app, conflict.env),
        data: buildEnvWritePayload(latest.secrets, envStaged),
        cas: latest.version,
      })
      await onEnvCommitted(conflict.env)
      setConflict(null)
      toast.success(`Re-applied staged changes in ${conflict.env} as v${latest.version + 1}`)
      if (countStagedChanges(staged).totalEdits <= Object.keys(envStaged).length) closeReview()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to re-apply changes')
    } finally {
      setResolving(false)
    }
  }

  const inspectLatest = async () => {
    if (!conflict || resolving) return
    setResolving(true)
    try {
      await onReloadLatest(conflict.env)
      setConflict(null)
      toast.info(`Loaded latest ${conflict.env}. Staged edits kept.`)
    } finally {
      setResolving(false)
    }
  }

  return (
    <div className="pointer-events-none sticky bottom-4 z-40 mt-auto flex justify-center pb-1">
      <div className="pointer-events-auto w-[min(720px,94%)]">
        {conflict ? (
          <div
            className="mb-2 rounded-lg border border-warning/40 bg-surface-elevated p-3 shadow-float"
            role="alert"
          >
            <p className="text-sm font-medium text-warning">Version conflict in {conflict.env}</p>
            <p className="mt-1 text-xs text-fg-muted">
              {buildEnvSubPath(app, conflict.env)} changed since v{conflict.localVersion}.{' '}
              {conflict.message}
            </p>
            <div className="mt-2.5 flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void inspectLatest()}
                disabled={resolving}
              >
                Inspect latest
              </Button>
              <Button size="sm" onClick={() => void reloadAndReapply()} disabled={resolving}>
                {resolving ? 'Reloading…' : 'Reload & re-apply'}
              </Button>
            </div>
          </div>
        ) : null}

        {reviewOpen && summary.totalEdits > 0 ? (
          <div className="mb-2 max-h-[60vh] overflow-y-auto rounded-lg border border-hairline-strong bg-surface-elevated shadow-float">
            <div className="flex items-center justify-between border-b border-hairline px-3.5 py-2.5">
              <p className="text-sm font-medium text-fg">
                Review changes
                <span className="ml-2 text-xs text-fg-subtle tabular-nums">
                  CAS writes to {mount}/{app}
                </span>
              </p>
              <Button variant="ghost" size="sm" onClick={() => setRevealed((v) => !v)}>
                {revealed ? <EyeOff /> : <Eye />} {revealed ? 'Mask' : 'Reveal'}
              </Button>
            </div>

            <div className="space-y-3 p-3.5">
              {stagedEnvs.map((env) => {
                const envChanges = staged[env] ?? {}
                const keys = Object.keys(envChanges).sort()
                const currentVersion = versionsByEnv[env] ?? 0
                const prod = isProductionEnv(env)
                return (
                  <section key={env} className="overflow-hidden rounded-md border border-hairline">
                    <div className="flex items-center justify-between bg-surface px-3 py-2">
                      <span className="inline-flex items-center gap-1.5 text-sm">
                        <span className={cn('size-1.5 rounded-full', envDotClass(env))} />
                        <span className="font-medium">{env}</span>
                        <span className="font-mono text-2xs text-fg-subtle tabular-nums">
                          v{currentVersion} → v{currentVersion + 1}
                        </span>
                        {prod ? <span className="text-2xs text-warning">production</span> : null}
                        {committingEnv === env ? (
                          <span className="inline-flex items-center gap-1 text-xs text-accent">
                            <Loader2 className="size-3 animate-spin" /> Committing…
                          </span>
                        ) : null}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onDiscardEnv(env)}
                        disabled={committing}
                      >
                        Discard
                      </Button>
                    </div>
                    <div className="divide-y divide-hairline">
                      {keys.map((key) => {
                        const next = envChanges[key]
                        const prev = secretsByEnv[env]?.[key]
                        const isDelete = next === null
                        const isAdd = prev === undefined && !isDelete
                        return (
                          <div key={key} className="group flex items-start gap-3 px-3 py-2 text-xs">
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="truncate font-mono text-sm text-fg">{key}</p>
                              <div className="flex flex-wrap items-center gap-1.5 font-mono">
                                {!isAdd ? (
                                  <span className="max-w-full rounded-sm bg-danger/10 px-1.5 py-0.5 break-all text-danger">
                                    − {preview(prev, revealed)}
                                  </span>
                                ) : null}
                                {!isAdd && !isDelete ? (
                                  <span className="text-fg-subtle">→</span>
                                ) : null}
                                {!isDelete ? (
                                  <span className="max-w-full rounded-sm bg-success/10 px-1.5 py-0.5 break-all text-success">
                                    + {preview(next ?? undefined, revealed)}
                                  </span>
                                ) : (
                                  <span className="text-fg-subtle">
                                    removed in v{currentVersion + 1}
                                  </span>
                                )}
                              </div>
                            </div>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => onRemoveStagedKey(env, key)}
                              disabled={committing}
                              title={`Revert ${key} in ${env}`}
                              className="opacity-0 group-hover:opacity-100"
                            >
                              <Undo2 />
                            </Button>
                          </div>
                        )
                      })}
                    </div>
                  </section>
                )
              })}

              {summary.touchesProduction ? (
                <div className="rounded-md border border-warning/35 bg-warning/10 p-3">
                  <p className="text-sm font-medium text-warning">Production changes</p>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    This writes directly to production. Check every diff above before committing.
                  </p>
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm select-none">
                    <Checkbox
                      checked={prodConfirmed}
                      onCheckedChange={(c) => setProdConfirmed(Boolean(c))}
                      disabled={committing}
                    />
                    <span>I verified these production changes</span>
                  </label>
                </div>
              ) : null}

              {error ? <p className="text-xs text-danger">{error}</p> : null}
            </div>
          </div>
        ) : null}

        {summary.totalEdits > 0 ? (
          <div
            role="region"
            aria-label="Staged changes"
            className="flex h-12 items-center justify-between gap-3 rounded-lg border border-hairline-strong bg-surface-elevated px-3 shadow-float"
          >
            <span className="flex min-w-0 items-center gap-2 text-sm text-fg">
              <span className="size-1.5 shrink-0 rounded-full bg-warning" />
              <span className="truncate">
                <span className="font-medium tabular-nums">{summary.totalEdits}</span>{' '}
                {summary.totalEdits === 1 ? 'change' : 'changes'}
                <span className="text-fg-subtle"> · {stagedEnvs.join(', ')}</span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <Button variant="ghost" size="sm" onClick={onDiscardAll} disabled={committing}>
                Discard
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onReviewOpenChange(!reviewOpen)}
                disabled={committing}
              >
                {reviewOpen ? 'Close review' : 'Review'}
              </Button>
              <Button
                size="sm"
                className="gap-2.5"
                onClick={() => {
                  if (summary.touchesProduction && !reviewOpen) {
                    onReviewOpenChange(true)
                    return
                  }
                  void commitAll()
                }}
                disabled={committing || (summary.touchesProduction && !prodConfirmed)}
                title={
                  summary.touchesProduction && !reviewOpen
                    ? 'Review to confirm production changes'
                    : undefined
                }
              >
                {committing ? 'Committing…' : `Commit ${summary.totalEdits}`}
                <Kbd>⌘S</Kbd>
              </Button>
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
