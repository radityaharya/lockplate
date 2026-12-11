import { useMemo, useState } from 'react'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowLeftRight,
  Clock,
  Eye,
  EyeOff,
  Flame,
  GitCompare,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
} from 'lucide-react'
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
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import {
  cn,
  envToneClass,
  formatRelativeTime,
  normalizeMountPath,
  normalizeSubPath,
} from '@/lib/utils'

export interface VersionsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  path: string
  envLabel?: string
  initialVersionA?: number
  initialVersionB?: number
}

interface ParsedVersionRow {
  version: number
  createdTime: string | null
  deletionTime: string | null
  destroyed: boolean
  isDeleted: boolean
  isActive: boolean
}

type DiffStatus = 'added' | 'removed' | 'changed' | 'unchanged'
type DiffFilter = 'all' | DiffStatus

interface VersionDiffRow {
  key: string
  status: DiffStatus
  valueA?: string
  valueB?: string
}

function normalizeKvData(data: Record<string, unknown> | null | undefined): Record<string, string> {
  if (!data) return {}
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(data)) {
    if (v === null || v === undefined) continue
    result[k] = typeof v === 'string' ? v : JSON.stringify(v)
  }
  return result
}

function formatExactTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Unknown timestamp'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.toLocaleString()} (${date.toISOString()})`
}

function maskValue(value: string): string {
  if (value.length === 0) return '(empty)'
  return '•'.repeat(Math.min(Math.max(value.length, 6), 24))
}

export function VersionsDrawer({
  open,
  onOpenChange,
  mount,
  path,
  envLabel,
  initialVersionA,
  initialVersionB,
}: VersionsDrawerProps) {
  const cleanMount = normalizeMountPath(mount)
  const cleanPath = normalizeSubPath(path)

  return (
    <TooltipProvider>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="max-w-4xl">
          {open ? (
            <VersionsDrawerBody
              key={`${cleanMount}:${cleanPath}:${initialVersionA ?? ''}:${initialVersionB ?? ''}`}
              cleanMount={cleanMount}
              cleanPath={cleanPath}
              envLabel={envLabel}
              initialVersionA={initialVersionA}
              initialVersionB={initialVersionB}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </TooltipProvider>
  )
}

interface VersionsDrawerBodyProps {
  cleanMount: string
  cleanPath: string
  envLabel?: string
  initialVersionA?: number
  initialVersionB?: number
}

function VersionsDrawerBody({
  cleanMount,
  cleanPath,
  envLabel,
  initialVersionA,
  initialVersionB,
}: VersionsDrawerBodyProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const [overrideA, setOverrideA] = useState<number | undefined>(initialVersionA)
  const [overrideB, setOverrideB] = useState<number | undefined>(initialVersionB)
  const [diffFilter, setDiffFilter] = useState<DiffFilter>('all')
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch] = useDebouncedValue(searchText, { wait: 150 })
  const [revealed, setRevealed] = useState(false)
  const [destroyTarget, setDestroyTarget] = useState<number | null>(null)
  const [prodActionConfirm, setProdActionConfirm] = useState<{
    kind: 'rollback' | 'soft_delete'
    version: number
  } | null>(null)
  const [busyVersionAction, setBusyVersionAction] = useState<string | null>(null)

  const isProdTarget = Boolean(
    envLabel &&
    (envLabel.trim().toLowerCase() === 'production' || envLabel.trim().toLowerCase() === 'prod'),
  )

  const metadataQuery = useQuery({
    ...baoQueries.kvMetadata(client, cleanMount, cleanPath),
    enabled: Boolean(cleanMount && cleanPath),
  })

  const versions = useMemo<ParsedVersionRow[]>(() => {
    const rawVersions = metadataQuery.data?.versions ?? {}
    return Object.entries(rawVersions)
      .map(([verStr, entry]) => {
        const version = Number.parseInt(verStr, 10)
        const deletionTime =
          entry.deletion_time && entry.deletion_time.trim() !== '' ? entry.deletion_time : null
        const destroyed = Boolean(entry.destroyed)
        const isDeleted = !destroyed && Boolean(deletionTime)
        return {
          version,
          createdTime: entry.created_time ?? null,
          deletionTime,
          destroyed,
          isDeleted,
          isActive: !destroyed && !isDeleted,
        }
      })
      .filter((row) => Number.isFinite(row.version))
      .sort((a, b) => b.version - a.version)
  }, [metadataQuery.data])

  const versionMap = useMemo(() => {
    const map = new Map<number, ParsedVersionRow>()
    for (const row of versions) {
      map.set(row.version, row)
    }
    return map
  }, [versions])

  const currentVersion = metadataQuery.data?.current_version ?? versions[0]?.version ?? 0

  const activeVersions = useMemo(() => versions.filter((v) => v.isActive), [versions])
  const fallbackB = activeVersions[0]?.version ?? versions[0]?.version
  const fallbackA = activeVersions[1]?.version ?? activeVersions[0]?.version ?? versions[0]?.version

  const versionA =
    overrideA !== undefined && (versions.length === 0 || versionMap.has(overrideA))
      ? overrideA
      : fallbackA
  const versionB =
    overrideB !== undefined && (versions.length === 0 || versionMap.has(overrideB))
      ? overrideB
      : fallbackB

  const versionAMeta = versionA !== undefined ? versionMap.get(versionA) : undefined
  const versionBMeta = versionB !== undefined ? versionMap.get(versionB) : undefined

  const canReadVersionA = versionA !== undefined && (versionAMeta?.isActive ?? false)
  const canReadVersionB = versionB !== undefined && (versionBMeta?.isActive ?? false)

  const secretAQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, cleanPath, versionA),
    enabled: canReadVersionA,
  })

  const secretBQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, cleanPath, versionB),
    enabled: canReadVersionB,
  })

  const dataA = useMemo(
    () => (canReadVersionA ? normalizeKvData(secretAQuery.data?.data) : {}),
    [canReadVersionA, secretAQuery.data],
  )
  const dataB = useMemo(
    () => (canReadVersionB ? normalizeKvData(secretBQuery.data?.data) : {}),
    [canReadVersionB, secretBQuery.data],
  )

  const diffRows = useMemo<VersionDiffRow[]>(() => {
    const keys = new Set([...Object.keys(dataA), ...Object.keys(dataB)])
    const rows: VersionDiffRow[] = []
    for (const key of [...keys].sort((a, b) => a.localeCompare(b))) {
      const hasA = key in dataA
      const hasB = key in dataB
      const valA = dataA[key]
      const valB = dataB[key]
      if (!hasA && hasB) {
        rows.push({ key, status: 'added', valueB: valB })
      } else if (hasA && !hasB) {
        rows.push({ key, status: 'removed', valueA: valA })
      } else if (valA !== valB) {
        rows.push({ key, status: 'changed', valueA: valA, valueB: valB })
      } else {
        rows.push({ key, status: 'unchanged', valueA: valA, valueB: valB })
      }
    }
    return rows
  }, [dataA, dataB])

  const diffCounts = useMemo(() => {
    const counts: Record<DiffFilter, number> = {
      all: diffRows.length,
      added: 0,
      removed: 0,
      changed: 0,
      unchanged: 0,
    }
    for (const row of diffRows) {
      counts[row.status]++
    }
    return counts
  }, [diffRows])

  const filteredDiffRows = useMemo(() => {
    const needle = debouncedSearch.trim().toLowerCase()
    return diffRows.filter((row) => {
      if (diffFilter !== 'all' && row.status !== diffFilter) return false
      if (!needle) return true
      if (row.key.toLowerCase().includes(needle)) return true
      if (revealed) {
        if (row.valueA?.toLowerCase().includes(needle)) return true
        if (row.valueB?.toLowerCase().includes(needle)) return true
      }
      return false
    })
  }, [diffRows, diffFilter, debouncedSearch, revealed])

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
      await invalidateSecretQueries()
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
      await invalidateSecretQueries()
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
      await invalidateSecretQueries()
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
      await invalidateSecretQueries()
      setOverrideA(currentVersion || fromVersion)
      setOverrideB(newVersion)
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

  const envTone = envLabel ? envToneClass(envLabel) : null
  const isDiffLoading =
    (canReadVersionA && secretAQuery.isLoading) || (canReadVersionB && secretBQuery.isLoading)

  function handleSwapVersions() {
    setOverrideA(versionB)
    setOverrideB(versionA)
  }

  return (
    <>
      <SheetHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-accent/35 bg-accent-soft text-accent">
              <History className="size-3.5" />
            </div>
            <SheetTitle className="truncate">Version History &amp; Diff</SheetTitle>
            {envTone ? (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium',
                  envTone.badge,
                )}
              >
                <span className={cn('size-1.5 rounded-full', envTone.dot)} />
                {envTone.label}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {metadataQuery.data ? (
              <>
                <Badge variant="default" className="font-mono">
                  latest v{currentVersion}
                </Badge>
                {metadataQuery.data.cas_required ? (
                  <Badge variant="info">CAS enforced</Badge>
                ) : null}
                {metadataQuery.data.max_versions > 0 ? (
                  <Badge variant="secondary" className="font-mono">
                    max {metadataQuery.data.max_versions}
                  </Badge>
                ) : null}
              </>
            ) : null}
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => void metadataQuery.refetch()}
              disabled={metadataQuery.isFetching}
              title="Refresh version metadata"
            >
              <RefreshCw className={cn('size-3.5', metadataQuery.isFetching && 'animate-spin')} />
            </Button>
          </div>
        </div>
        <SheetDescription className="truncate font-mono text-[11px]">
          {cleanMount}/{cleanPath}
        </SheetDescription>
      </SheetHeader>

      <SheetBody className="flex flex-col gap-5 overflow-y-auto">
        {/* Version Timeline Section */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-fg-muted uppercase">
              <Clock className="size-3.5 text-accent" />
              Version Timeline ({versions.length})
            </h3>
            <span className="text-[11px] text-fg-subtle">
              Rollback writes a new version with CAS v{currentVersion}
            </span>
          </div>

          {metadataQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-12 w-full rounded-xl" />
            </div>
          ) : metadataQuery.isError ? (
            <div className="rounded-xl border border-danger/35 bg-danger/10 p-4 text-xs text-danger">
              Failed to load KV metadata:{' '}
              {metadataQuery.error instanceof Error ? metadataQuery.error.message : 'Unknown error'}
            </div>
          ) : versions.length === 0 ? (
            <div className="rounded-xl border border-hairline bg-canvas/50 p-6 text-center text-xs text-fg-muted">
              No versions found for this secret path.
            </div>
          ) : (
            <ScrollArea className="max-h-60 rounded-xl border border-hairline bg-canvas/50">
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
                        'flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-surface-elevated/45',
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
                              <Badge variant="success" className="text-[10px]">
                                Latest
                              </Badge>
                            ) : null}
                            {row.destroyed ? (
                              <Badge variant="danger" className="text-[10px]">
                                Destroyed
                              </Badge>
                            ) : row.isDeleted ? (
                              <Badge variant="warning" className="text-[10px]">
                                Deleted
                              </Badge>
                            ) : null}
                            <Tooltip>
                              <TooltipTrigger className="cursor-default font-mono text-[11px] text-fg-muted hover:text-fg">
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
                            onClick={() => setOverrideA(row.version)}
                            className={cn(
                              'cursor-pointer rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors',
                              isSelectedA ? 'bg-info/25 text-info' : 'text-fg-subtle hover:text-fg',
                            )}
                            title={`Compare v${row.version} as Base (A)`}
                          >
                            A
                          </button>
                          <button
                            type="button"
                            onClick={() => setOverrideB(row.version)}
                            className={cn(
                              'cursor-pointer rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors',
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

        {/* Side-by-Side Diff Viewer */}
        <section className="flex min-h-0 flex-1 flex-col space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-fg-muted uppercase">
              <GitCompare className="size-3.5 text-info" />
              Side-by-Side Diff
            </h3>

            {/* Version A vs B Dropdowns */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-info/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-info">
                  A
                </span>
                <Select
                  value={versionA !== undefined ? String(versionA) : ''}
                  onValueChange={(val) => {
                    if (val) setOverrideA(Number.parseInt(val, 10))
                  }}
                  disabled={versions.length === 0}
                >
                  <SelectTrigger className="h-7.5 w-32 font-mono text-xs">
                    <SelectValue placeholder="Version A" />
                  </SelectTrigger>
                  <SelectContent>
                    {versions.map((v) => (
                      <SelectItem key={`a-${v.version}`} value={String(v.version)}>
                        v{v.version}
                        {v.destroyed ? ' (destroyed)' : v.isDeleted ? ' (deleted)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                size="icon-sm"
                variant="ghost"
                onClick={handleSwapVersions}
                disabled={versionA === undefined || versionB === undefined}
                title="Swap versions A and B"
              >
                <ArrowLeftRight className="size-3.5" />
              </Button>

              <div className="flex items-center gap-1.5">
                <span className="rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent">
                  B
                </span>
                <Select
                  value={versionB !== undefined ? String(versionB) : ''}
                  onValueChange={(val) => {
                    if (val) setOverrideB(Number.parseInt(val, 10))
                  }}
                  disabled={versions.length === 0}
                >
                  <SelectTrigger className="h-7.5 w-32 font-mono text-xs">
                    <SelectValue placeholder="Version B" />
                  </SelectTrigger>
                  <SelectContent>
                    {versions.map((v) => (
                      <SelectItem key={`b-${v.version}`} value={String(v.version)}>
                        v{v.version}
                        {v.destroyed ? ' (destroyed)' : v.isDeleted ? ' (deleted)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Diff Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas/60 p-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['all', 'All'],
                  ['added', 'Added'],
                  ['removed', 'Removed'],
                  ['changed', 'Changed'],
                  ['unchanged', 'Unchanged'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDiffFilter(key)}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                    diffFilter === key
                      ? 'bg-surface-elevated text-fg shadow-xs'
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  <span>{label}</span>
                  <span className="font-mono text-[10px] text-fg-subtle tabular-nums">
                    {diffCounts[key]}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative w-44">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <Input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Filter keys…"
                  className="h-7.5 pl-8 font-mono text-xs"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-fg-muted select-none">
                <Switch
                  size="sm"
                  checked={revealed}
                  onCheckedChange={(checked) => setRevealed(Boolean(checked))}
                />
                {revealed ? (
                  <Eye className="size-3.5 text-accent" />
                ) : (
                  <EyeOff className="size-3.5 text-fg-subtle" />
                )}
                <span>Reveal</span>
              </label>
            </div>
          </div>

          {/* Warnings for unavailable selected versions */}
          {(versionAMeta && !versionAMeta.isActive) || (versionBMeta && !versionBMeta.isActive) ? (
            <div className="flex items-start gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <div>
                {versionAMeta && !versionAMeta.isActive ? (
                  <span>
                    Version A (v{versionAMeta.version}) is{' '}
                    {versionAMeta.destroyed ? 'permanently destroyed' : 'soft-deleted'} and its data
                    cannot be read.{' '}
                  </span>
                ) : null}
                {versionBMeta && !versionBMeta.isActive ? (
                  <span>
                    Version B (v{versionBMeta.version}) is{' '}
                    {versionBMeta.destroyed ? 'permanently destroyed' : 'soft-deleted'} and its data
                    cannot be read.
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Diff Table */}
          <div className="overflow-hidden rounded-xl border border-hairline bg-canvas/50">
            <div className="grid grid-cols-[minmax(140px,1.1fr)_1fr_1fr] border-b border-hairline bg-surface-elevated/60 px-3 py-2 text-[11px] font-semibold tracking-wide text-fg-muted uppercase">
              <div>Key</div>
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-info/15 px-1 font-mono text-[10px] text-info">A</span>
                <span className="font-mono">{versionA !== undefined ? `v${versionA}` : '—'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-accent/15 px-1 font-mono text-[10px] text-accent">
                  B
                </span>
                <span className="font-mono">{versionB !== undefined ? `v${versionB}` : '—'}</span>
              </div>
            </div>

            {isDiffLoading ? (
              <div className="space-y-2 p-3">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : filteredDiffRows.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-fg-muted">
                {diffRows.length === 0
                  ? 'No keys to compare between selected versions.'
                  : 'No keys match the active filter.'}
              </div>
            ) : (
              <div className="max-h-[420px] divide-y divide-hairline/60 overflow-y-auto">
                {filteredDiffRows.map((row) => (
                  <div
                    key={row.key}
                    className={cn(
                      'grid grid-cols-[minmax(140px,1.1fr)_1fr_1fr] items-start gap-3 px-3 py-2.5 text-xs',
                      row.status === 'added' && 'bg-success/8',
                      row.status === 'removed' && 'bg-danger/8',
                      row.status === 'changed' && 'bg-warning/8',
                    )}
                  >
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="truncate font-mono font-medium text-fg" title={row.key}>
                        {row.key}
                      </span>
                      <div>
                        <DiffStatusBadge status={row.status} />
                      </div>
                    </div>

                    <div className="min-w-0 rounded-md border border-hairline/60 bg-canvas/70 px-2.5 py-1.5 font-mono text-[11px] break-all whitespace-pre-wrap">
                      {row.valueA !== undefined ? (
                        <span
                          className={cn(
                            row.status === 'removed'
                              ? 'text-danger'
                              : row.status === 'changed'
                                ? 'text-warning'
                                : 'text-fg-muted',
                          )}
                        >
                          {revealed ? row.valueA || '(empty)' : maskValue(row.valueA)}
                        </span>
                      ) : (
                        <span className="italic text-fg-subtle">— absent —</span>
                      )}
                    </div>

                    <div className="min-w-0 rounded-md border border-hairline/60 bg-canvas/70 px-2.5 py-1.5 font-mono text-[11px] break-all whitespace-pre-wrap">
                      {row.valueB !== undefined ? (
                        <span
                          className={cn(
                            row.status === 'added'
                              ? 'text-success'
                              : row.status === 'changed'
                                ? 'text-accent'
                                : 'text-fg-muted',
                          )}
                        >
                          {revealed ? row.valueB || '(empty)' : maskValue(row.valueB)}
                        </span>
                      ) : (
                        <span className="italic text-fg-subtle">— absent —</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </SheetBody>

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

function DiffStatusBadge({ status }: { status: DiffStatus }) {
  switch (status) {
    case 'added':
      return (
        <Badge variant="success" className="text-[10px]">
          + Added
        </Badge>
      )
    case 'removed':
      return (
        <Badge variant="danger" className="text-[10px]">
          − Removed
        </Badge>
      )
    case 'changed':
      return (
        <Badge variant="warning" className="text-[10px]">
          ~ Changed
        </Badge>
      )
    case 'unchanged':
      return (
        <Badge variant="outline" className="text-[10px]">
          = Same
        </Badge>
      )
  }
}
