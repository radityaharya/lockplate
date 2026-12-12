import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Clock, Flame, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import { cn, formatRelativeTime } from '@/lib/utils'
import { formatExactTimestamp, normalizeKvData, type ParsedVersionRow } from './version-types'

export interface VersionTimelineProps {
  cleanMount: string
  cleanPath: string
  envLabel?: string
  isProdTarget: boolean
  versions: ParsedVersionRow[]
  currentVersion: number
  versionA?: number
  versionB?: number
  onSelectA: (version: number) => void
  onSelectB: (version: number) => void
  onRolledBack: (fromVersion: number, newVersion: number) => void
  isLoading: boolean
  error: unknown
  onInvalidated: () => Promise<void>
}

export function VersionTimeline({
  cleanMount,
  cleanPath,
  envLabel,
  isProdTarget,
  versions,
  currentVersion,
  versionA,
  versionB,
  onSelectA,
  onSelectB,
  onRolledBack,
  isLoading,
  error,
  onInvalidated,
}: VersionTimelineProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const [destroyTarget, setDestroyTarget] = useState<number | null>(null)
  const [prodActionConfirm, setProdActionConfirm] = useState<{
    kind: 'rollback' | 'soft_delete'
    version: number
  } | null>(null)
  const [busyVersionAction, setBusyVersionAction] = useState<string | null>(null)

  async function invalidateSecretQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(cleanMount, cleanPath) }),
      queryClient.invalidateQueries({
        queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, cleanPath],
      }),
    ])
  }

  const deleteVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      setBusyVersionAction(`delete:${version}`)
      await client.deleteKvVersions(cleanMount, cleanPath, [version])
      return version
    },
    onSuccess: async (version) => {
      toast.success(`Soft-deleted v${version}`)
      await onInvalidated()
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to soft-delete version')
    },
    onSettled: () => setBusyVersionAction(null),
  })

  const undeleteVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      setBusyVersionAction(`undelete:${version}`)
      await client.undeleteKvVersions(cleanMount, cleanPath, [version])
      return version
    },
    onSuccess: async (version) => {
      toast.success(`Restored soft-deleted v${version}`)
      await onInvalidated()
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to undelete version')
    },
    onSettled: () => setBusyVersionAction(null),
  })

  const destroyVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      setBusyVersionAction(`destroy:${version}`)
      await client.destroyKvVersions(cleanMount, cleanPath, [version])
      return version
    },
    onSuccess: async (version) => {
      toast.success(`Permanently destroyed v${version}`)
      setDestroyTarget(null)
      await onInvalidated()
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to destroy version')
    },
    onSettled: () => setBusyVersionAction(null),
  })

  const rollbackMutation = useMutation({
    mutationFn: async (targetVersion: number) => {
      setBusyVersionAction(`rollback:${targetVersion}`)
      const historical = await queryClient.fetchQuery(
        baoQueries.kvSecret(client, cleanMount, cleanPath, targetVersion),
      )
      const payload = normalizeKvData(historical.data)
      const created = await client.writeKvSecret({
        mount: cleanMount,
        path: cleanPath,
        data: payload,
        cas: currentVersion,
      })
      return { fromVersion: targetVersion, newVersion: created.version }
    },
    onSuccess: async ({ fromVersion, newVersion }) => {
      toast.success(`Rolled back to v${fromVersion} as new latest v${newVersion}`)
      await onInvalidated()
      onRolledBack(currentVersion || fromVersion, newVersion)
    },
    onError: async (err) => {
      if (err instanceof OpenBaoError && err.isCasConflict) {
        toast.error(
          'CAS conflict: this secret was modified concurrently. Metadata refreshed — please retry rollback.',
        )
        await invalidateSecretQueries()
        return
      }
      toast.error(err instanceof Error ? err.message : 'Rollback failed')
    },
    onSettled: () => setBusyVersionAction(null),
  })

  return (
    <>
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-sm font-medium text-fg">
            <Clock className="size-3.5 text-accent" />
            Versions ({versions.length})
          </h3>
          <span className="text-2xs text-fg-subtle">
            Rollback writes a new version with CAS v{currentVersion}
          </span>
        </div>

        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
        ) : error ? (
          <div className="rounded-lg border border-danger/35 bg-danger/10 p-4 text-xs text-danger">
            Failed to load KV metadata: {error instanceof Error ? error.message : 'Unknown error'}
          </div>
        ) : versions.length === 0 ? (
          <div className="rounded-lg border border-hairline bg-canvas p-6 text-center text-xs text-fg-muted">
            No versions found for this secret path.
          </div>
        ) : (
          <ScrollArea className="max-h-60 rounded-lg border border-hairline bg-canvas">
            <div className="divide-y divide-hairline/70">
              {versions.map((row) => {
                const isLatest = row.version === currentVersion
                const isSelectedA = versionA === row.version
                const isSelectedB = versionB === row.version
                const isRowBusy =
                  busyVersionAction !== null && busyVersionAction.endsWith(`:${row.version}`)

                return (
                  <div
                    key={row.version}
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-surface-elevated',
                      (isSelectedA || isSelectedB) && 'bg-accent-soft/25',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Badge
                        variant={isLatest ? 'default' : 'secondary'}
                        className="min-w-11 justify-center font-mono tabular-nums"
                      >
                        v{row.version}
                      </Badge>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isLatest ? (
                            <Badge variant="success" className="text-2xs">
                              Latest
                            </Badge>
                          ) : null}
                          {row.destroyed ? (
                            <Badge variant="danger" className="text-2xs">
                              Destroyed
                            </Badge>
                          ) : row.isDeleted ? (
                            <Badge variant="warning" className="text-2xs">
                              Deleted
                            </Badge>
                          ) : null}
                          <Tooltip>
                            <TooltipTrigger className="cursor-default font-mono text-2xs text-fg-muted hover:text-fg">
                              {formatRelativeTime(row.createdTime)}
                            </TooltipTrigger>
                            <TooltipContent>
                              <div>Created: {formatExactTimestamp(row.createdTime)}</div>
                              {row.deletionTime ? (
                                <div className="text-warning">
                                  Deleted: {formatExactTimestamp(row.deletionTime)}
                                </div>
                              ) : null}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Compare A / B selectors */}
                      <div className="mr-1 inline-flex items-center rounded-md border border-hairline bg-surface p-0.5">
                        <button
                          type="button"
                          onClick={() => onSelectA(row.version)}
                          className={cn(
                            'cursor-pointer rounded px-1.5 py-0.5 font-mono text-2xs font-semibold transition-colors',
                            isSelectedA ? 'bg-info/25 text-info' : 'text-fg-subtle hover:text-fg',
                          )}
                          title={`Compare v${row.version} as Base (A)`}
                        >
                          A
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectB(row.version)}
                          className={cn(
                            'cursor-pointer rounded px-1.5 py-0.5 font-mono text-2xs font-semibold transition-colors',
                            isSelectedB
                              ? 'bg-accent/25 text-accent'
                              : 'text-fg-subtle hover:text-fg',
                          )}
                          title={`Compare v${row.version} as Target (B)`}
                        >
                          B
                        </button>
                      </div>

                      {/* One-click Rollback */}
                      {row.isActive && !isLatest ? (
                        <Button
                          size="xs"
                          variant="secondary"
                          disabled={busyVersionAction !== null}
                          onClick={() => {
                            if (isProdTarget) {
                              setProdActionConfirm({ kind: 'rollback', version: row.version })
                            } else {
                              rollbackMutation.mutate(row.version)
                            }
                          }}
                          title={`Write v${row.version} data back as the latest version (CAS v${currentVersion})`}
                        >
                          <RotateCcw
                            className={cn(
                              'size-3 text-accent',
                              busyVersionAction === `rollback:${row.version}` && 'animate-spin',
                            )}
                          />
                          Rollback
                        </Button>
                      ) : null}

                      {/* Soft Delete / Undelete */}
                      {row.isActive ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={busyVersionAction !== null}
                          onClick={() => {
                            if (isProdTarget) {
                              setProdActionConfirm({ kind: 'soft_delete', version: row.version })
                            } else {
                              deleteVersionMutation.mutate(row.version)
                            }
                          }}
                          title={`Soft-delete v${row.version} (can be undeleted)`}
                        >
                          <Trash2 className="size-3 text-warning" />
                          Soft Delete
                        </Button>
                      ) : row.isDeleted ? (
                        <Button
                          size="xs"
                          variant="secondary"
                          disabled={busyVersionAction !== null}
                          onClick={() => undeleteVersionMutation.mutate(row.version)}
                          title={`Undelete v${row.version}`}
                        >
                          <Undo2 className="size-3 text-success" />
                          Undelete
                        </Button>
                      ) : null}

                      {/* Destroy */}
                      {!row.destroyed ? (
                        <Button
                          size="xs"
                          variant="destructive"
                          disabled={busyVersionAction !== null || isRowBusy}
                          onClick={() => setDestroyTarget(row.version)}
                          title={`Permanently destroy v${row.version}`}
                        >
                          <Flame className="size-3" />
                          Destroy
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          </ScrollArea>
        )}
      </section>

      {/* Production Confirmation for Rollback / Soft Delete */}
      <AlertDialog
        open={prodActionConfirm !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setProdActionConfirm(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-warning">
              <AlertTriangle className="size-4" />
              {prodActionConfirm?.kind === 'rollback'
                ? `Confirm Production Rollback to v${prodActionConfirm.version}`
                : `Confirm Production Soft Delete of v${prodActionConfirm?.version ?? ''}`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              You are modifying <strong className="font-mono text-fg">{envLabel}</strong> at{' '}
              <code className="font-mono">
                {cleanMount}/{cleanPath}
              </code>
              .{' '}
              {prodActionConfirm?.kind === 'rollback'
                ? `This writes v${prodActionConfirm.version}'s keys back as a new latest version (CAS v${currentVersion}).`
                : `This marks v${prodActionConfirm?.version ?? ''} as soft-deleted until undeleted.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-xs font-medium text-fg hover:bg-surface-elevated">
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant={prodActionConfirm?.kind === 'rollback' ? 'default' : 'destructive'}
              disabled={busyVersionAction !== null || prodActionConfirm === null}
              onClick={() => {
                if (!prodActionConfirm) return
                const action = prodActionConfirm
                setProdActionConfirm(null)
                if (action.kind === 'rollback') {
                  rollbackMutation.mutate(action.version)
                } else {
                  deleteVersionMutation.mutate(action.version)
                }
              }}
            >
              Confirm {prodActionConfirm?.kind === 'rollback' ? 'Rollback' : 'Soft Delete'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Permanent Destroy Confirmation Dialog */}
      <AlertDialog
        open={destroyTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDestroyTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-danger">
              <Flame className="size-4" />
              Permanently Destroy Version {destroyTarget !== null ? `v${destroyTarget}` : ''}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This calls{' '}
              <code className="font-mono">
                {cleanMount}/destroy/{cleanPath}
              </code>{' '}
              and cryptographically erases version{' '}
              <strong className="font-mono text-fg">v{destroyTarget}</strong>. Destroyed versions
              can never be read or undeleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-xs font-medium text-fg hover:bg-surface-elevated">
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={destroyVersionMutation.isPending || destroyTarget === null}
              onClick={() => {
                if (destroyTarget !== null) {
                  destroyVersionMutation.mutate(destroyTarget)
                }
              }}
            >
              <Flame className="size-3.5" />
              {destroyVersionMutation.isPending ? 'Destroying…' : `Destroy v${destroyTarget ?? ''}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
