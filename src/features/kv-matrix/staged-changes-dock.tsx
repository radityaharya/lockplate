import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  GitCommitHorizontal,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Undo2,
} from 'lucide-react'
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
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { cn, envToneClass, sortEnvironmentNames } from '@/lib/utils'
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
  errorMessage: string
}

function maskValue(value: string): string {
  if (value.length === 0) return '(empty)'
  const dotCount = Math.min(Math.max(value.length, 6), 16)
  return '•'.repeat(dotCount)
}

function formatDiffPreview(value: string | undefined, revealed: boolean): string {
  if (value === undefined) return '—'
  if (!revealed) return maskValue(value)
  if (value === '') return '(empty string)'
  return value.length > 140 ? `${value.slice(0, 140)}…` : value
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
  const [revealValues, setRevealValues] = useState(false)
  const [prodConfirmed, setProdConfirmed] = useState(false)
  const [isCommitting, setIsCommitting] = useState(false)
  const [committingEnv, setCommittingEnv] = useState<string | null>(null)
  const [commitError, setCommitError] = useState<string | null>(null)
  const [casConflict, setCasConflict] = useState<CasConflictState | null>(null)
  const [isResolvingConflict, setIsResolvingConflict] = useState(false)

  const summary = useMemo(() => countStagedChanges(staged), [staged])

  const stagedEnvs = useMemo(() => {
    const envs = Object.entries(staged)
      .filter(([, map]) => Object.keys(map).length > 0)
      .map(([env]) => env)
    return sortEnvironmentNames(envs)
  }, [staged])

  const handleReviewOpenChange = (open: boolean) => {
    if (!open) {
      setProdConfirmed(false)
      setCommitError(null)
      setRevealValues(false)
    }
    onReviewOpenChange(open)
  }

  useEffect(() => {
    if (summary.totalEdits === 0 && reviewOpen) {
      onReviewOpenChange(false)
    }
  }, [summary.totalEdits, reviewOpen, onReviewOpenChange])

  const handleCommitAll = async () => {
    if (isCommitting || stagedEnvs.length === 0) return
    if (summary.touchesProduction && !prodConfirmed) return

    setIsCommitting(true)
    setCommitError(null)

    let committedCount = 0

    try {
      for (const env of stagedEnvs) {
        const envStaged = staged[env]
        if (!envStaged || Object.keys(envStaged).length === 0) continue

        setCommittingEnv(env)
        const baseSecrets = secretsByEnv[env] ?? {}
        const currentVersion = versionsByEnv[env] ?? 0
        const payload = buildEnvWritePayload(baseSecrets, envStaged)

        try {
          await client.writeKvSecret({
            mount,
            path: buildEnvSubPath(app, env),
            data: payload,
            cas: currentVersion,
          })
          committedCount += 1
          await onEnvCommitted(env)
        } catch (err) {
          if (err instanceof OpenBaoError && err.isCasConflict) {
            setCasConflict({
              env,
              localVersion: currentVersion,
              errorMessage:
                err.errors.join('; ') ||
                'Check-and-set parameter did not match the current version.',
            })
            return
          }
          const message = err instanceof Error ? err.message : `Failed to commit ${env}`
          setCommitError(message)
          toast.error(`Commit failed on ${env}: ${message}`)
          return
        }
      }

      if (committedCount > 0) {
        toast.success(
          `Committed staged changes to ${committedCount} ${committedCount === 1 ? 'environment' : 'environments'}`,
        )
        handleReviewOpenChange(false)
      }
    } finally {
      setIsCommitting(false)
      setCommittingEnv(null)
    }
  }

  const handleReloadAndReapply = async () => {
    if (!casConflict || isResolvingConflict) return
    const conflictEnv = casConflict.env
    const envStaged = staged[conflictEnv]
    if (!envStaged || Object.keys(envStaged).length === 0) {
      setCasConflict(null)
      return
    }

    setIsResolvingConflict(true)
    try {
      const latest = await onReloadLatest(conflictEnv)
      if (!latest) {
        toast.error(`Unable to reload latest state for ${conflictEnv}`)
        return
      }

      const payload = buildEnvWritePayload(latest.secrets, envStaged)
      await client.writeKvSecret({
        mount,
        path: buildEnvSubPath(app, conflictEnv),
        data: payload,
        cas: latest.version,
      })

      await onEnvCommitted(conflictEnv)
      setCasConflict(null)
      toast.success(
        `Reloaded ${conflictEnv} (v${latest.version}) and re-applied staged changes → v${latest.version + 1}`,
      )
    } catch (err) {
      if (err instanceof OpenBaoError && err.isCasConflict) {
        setCasConflict({
          env: conflictEnv,
          localVersion: casConflict.localVersion,
          errorMessage:
            err.errors.join('; ') ||
            'Another concurrent write occurred while re-applying. Try again or inspect latest.',
        })
      } else {
        toast.error(err instanceof Error ? err.message : 'Failed to re-apply changes')
      }
    } finally {
      setIsResolvingConflict(false)
    }
  }

  const handleInspectLatest = async () => {
    if (!casConflict || isResolvingConflict) return
    const conflictEnv = casConflict.env
    setIsResolvingConflict(true)
    try {
      await onReloadLatest(conflictEnv)
      setCasConflict(null)
      handleReviewOpenChange(false)
      toast.info(`Loaded latest values for ${conflictEnv}. Your staged edits remain preserved.`)
    } finally {
      setIsResolvingConflict(false)
    }
  }

  if (summary.totalEdits === 0 && !casConflict) {
    return null
  }

  return (
    <>
      {summary.totalEdits > 0 ? (
        <div
          role="region"
          aria-label="Staged changes dock"
          className="fixed bottom-5 left-1/2 z-40 w-[min(92vw,760px)] -translate-x-1/2"
        >
          <div
            className={cn(
              'flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-surface/95 px-4 py-3 shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-md transition-colors',
              summary.touchesProduction
                ? 'border-warning/45 ring-1 ring-warning/20'
                : 'border-accent/40 ring-1 ring-accent/20',
            )}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="relative flex size-2.5">
                <span
                  className={cn(
                    'absolute inline-flex h-full w-full animate-ping rounded-full opacity-75',
                    summary.touchesProduction ? 'bg-warning' : 'bg-accent',
                  )}
                />
                <span
                  className={cn(
                    'relative inline-flex size-2.5 rounded-full',
                    summary.touchesProduction ? 'bg-warning' : 'bg-accent',
                  )}
                />
              </span>

              <div className="flex items-center gap-1.5 text-xs font-medium text-fg">
                <span className="tabular-nums font-semibold">
                  {summary.totalEdits} staged {summary.totalEdits === 1 ? 'edit' : 'edits'}
                </span>
                <span className="text-fg-subtle">across</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {stagedEnvs.map((env) => {
                  const tone = envToneClass(env)
                  const count = Object.keys(staged[env] ?? {}).length
                  return (
                    <span
                      key={env}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                        tone.badge,
                      )}
                    >
                      <span className={cn('size-1.5 rounded-full', tone.dot)} />
                      <span>{env}</span>
                      <span className="tabular-nums opacity-80">({count})</span>
                    </span>
                  )
                })}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={onDiscardAll}
                disabled={isCommitting}
                className="text-fg-muted hover:text-danger"
              >
                <Trash2 className="size-3.5" />
                Discard
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={() => handleReviewOpenChange(true)}
                disabled={isCommitting}
                className="gap-2"
              >
                <GitCommitHorizontal className="size-3.5" />
                <span>Review &amp; Commit</span>
                <Kbd className="border-accent-fg/20 bg-accent-fg/15 text-accent-fg shadow-none">
                  ⌘S
                </Kbd>
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <Dialog open={reviewOpen} onOpenChange={handleReviewOpenChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <div className="flex items-center justify-between gap-3">
              <div>
                <DialogTitle className="flex items-center gap-2">
                  <GitCommitHorizontal className="size-4 text-accent" />
                  Review &amp; Commit Staged Changes
                </DialogTitle>
                <DialogDescription className="mt-1">
                  Atomic check-and-set (CAS) writes per environment under{' '}
                  <span className="font-mono text-fg">
                    {mount}/{app}
                  </span>
                  .
                </DialogDescription>
              </div>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => setRevealValues((prev) => !prev)}
              >
                {revealValues ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                {revealValues ? 'Mask Diffs' : 'Reveal Diffs'}
              </Button>
            </div>
          </DialogHeader>

          <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
            {stagedEnvs.map((env) => {
              const envChanges = staged[env] ?? {}
              const keys = Object.keys(envChanges).sort((a, b) => a.localeCompare(b))
              const baseSecrets = secretsByEnv[env] ?? {}
              const currentVersion = versionsByEnv[env] ?? 0
              const tone = envToneClass(env)
              const isProd = isProductionEnv(env)
              const isActiveEnv = committingEnv === env

              return (
                <div
                  key={env}
                  className={cn(
                    'overflow-hidden rounded-xl border bg-canvas/60',
                    isProd ? 'border-env-prod/40' : 'border-hairline',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-hairline bg-surface-elevated/60 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold',
                          tone.badge,
                        )}
                      >
                        <span className={cn('size-1.5 rounded-full', tone.dot)} />
                        {env}
                      </span>
                      <span className="font-mono text-[11px] text-fg-muted tabular-nums">
                        v{currentVersion} → v{currentVersion + 1}
                      </span>
                      <Badge variant="secondary" className="tabular-nums">
                        {keys.length} {keys.length === 1 ? 'change' : 'changes'}
                      </Badge>
                      {isActiveEnv ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-accent">
                          <Loader2 className="size-3 animate-spin" />
                          Committing…
                        </span>
                      ) : null}
                    </div>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => onDiscardEnv(env)}
                      disabled={isCommitting}
                      className="text-fg-subtle hover:text-danger"
                    >
                      Discard env
                    </Button>
                  </div>

                  <div className="divide-y divide-hairline/70">
                    {keys.map((key) => {
                      const nextVal = envChanges[key]
                      const prevVal = baseSecrets[key]
                      const isDelete = nextVal === null
                      const isAdd = prevVal === undefined && !isDelete

                      return (
                        <div
                          key={key}
                          className="group flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center gap-2">
                              {isDelete ? (
                                <Badge variant="danger" className="px-1.5 py-0 text-[10px]">
                                  DEL
                                </Badge>
                              ) : isAdd ? (
                                <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                                  ADD
                                </Badge>
                              ) : (
                                <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                                  EDIT
                                </Badge>
                              )}
                              <span className="truncate font-mono font-semibold text-fg">
                                {key}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                              {!isAdd ? (
                                <span
                                  className={cn(
                                    'max-w-full rounded border border-danger/25 bg-danger/10 px-1.5 py-0.5 break-all text-danger/90',
                                    isDelete && 'line-through',
                                  )}
                                >
                                  {formatDiffPreview(prevVal, revealValues)}
                                </span>
                              ) : null}

                              {!isAdd && !isDelete ? (
                                <ArrowRight className="size-3 shrink-0 text-fg-subtle" />
                              ) : null}

                              {!isDelete ? (
                                <span className="max-w-full rounded border border-success/25 bg-success/10 px-1.5 py-0.5 break-all text-success">
                                  {formatDiffPreview(nextVal ?? undefined, revealValues)}
                                </span>
                              ) : (
                                <span className="text-[11px] italic text-fg-subtle">
                                  Key will be removed in v{currentVersion + 1}
                                </span>
                              )}
                            </div>
                          </div>

                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => onRemoveStagedKey(env, key)}
                            disabled={isCommitting}
                            title={`Revert ${key} in ${env}`}
                            className="shrink-0 text-fg-subtle opacity-70 hover:text-fg group-hover:opacity-100"
                          >
                            <Undo2 className="size-3.5" />
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          {summary.touchesProduction ? (
            <div className="mt-4 rounded-xl border border-env-prod/40 bg-env-prod/10 p-3.5">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-env-prod" />
                <div className="space-y-2.5">
                  <div>
                    <p className="text-xs font-semibold text-env-prod">
                      Production environment modification
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-fg-muted">
                      This commit writes directly to production secrets. Confirm you have verified
                      every key and value above before proceeding.
                    </p>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-fg select-none">
                    <Checkbox
                      checked={prodConfirmed}
                      onCheckedChange={(checked) => setProdConfirmed(Boolean(checked))}
                      disabled={isCommitting}
                    />
                    <span>I confirm I want to commit these changes to production</span>
                  </label>
                </div>
              </div>
            </div>
          ) : null}

          {commitError ? (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-danger/35 bg-danger/10 px-3 py-2.5 text-xs text-danger">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{commitError}</span>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => handleReviewOpenChange(false)}
              disabled={isCommitting}
            >
              Cancel
            </Button>
            <Button
              variant="default"
              onClick={() => void handleCommitAll()}
              disabled={
                isCommitting ||
                stagedEnvs.length === 0 ||
                (summary.touchesProduction && !prodConfirmed)
              }
            >
              {isCommitting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Committing {committingEnv ?? ''}…
                </>
              ) : (
                <>
                  <Check className="size-3.5" />
                  Commit {summary.totalEdits} {summary.totalEdits === 1 ? 'Change' : 'Changes'}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(casConflict)}
        onOpenChange={(open) => {
          if (!open && !isResolvingConflict) {
            setCasConflict(null)
          }
        }}
      >
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-warning">
              <AlertTriangle className="size-4.5 shrink-0" />
              Check-and-Set (CAS) Version Conflict
            </AlertDialogTitle>
            <AlertDialogDescription>
              Another user or automation updated{' '}
              <span className="font-mono font-semibold text-fg">
                {mount}/{app}/{casConflict?.env}
              </span>{' '}
              after your workspace loaded version{' '}
              <span className="font-mono font-semibold text-fg">
                v{casConflict?.localVersion ?? 0}
              </span>
              . OpenBao rejected the write to prevent overwriting concurrent changes.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {casConflict ? (
            <div className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-warning">
              {casConflict.errorMessage}
            </div>
          ) : null}

          <p className="mt-3 text-xs leading-relaxed text-fg-muted">
            Choose <strong className="text-fg">Reload Latest &amp; Re-apply</strong> to fetch the
            newest server snapshot and merge your staged key edits onto the latest version, or{' '}
            <strong className="text-fg">Inspect Latest</strong> to review the updated matrix first.
          </p>

          <AlertDialogFooter>
            <Button
              variant="secondary"
              onClick={() => void handleInspectLatest()}
              disabled={isResolvingConflict}
            >
              Inspect Latest
            </Button>
            <Button
              variant="default"
              onClick={() => void handleReloadAndReapply()}
              disabled={isResolvingConflict}
            >
              {isResolvingConflict ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Reloading…
                </>
              ) : (
                <>
                  <RefreshCw className="size-3.5" />
                  Reload Latest &amp; Re-apply
                </>
              )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
