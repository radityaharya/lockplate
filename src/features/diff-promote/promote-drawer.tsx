import { useMemo, useState } from 'react'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckSquare,
  Eye,
  EyeOff,
  GitPullRequestArrow,
  Layers,
  Lock,
  Search,
  Send,
  ShieldAlert,
  Square,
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
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import { Switch } from '@/components/ui/switch'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import { cn, envToneClass, normalizeMountPath } from '@/lib/utils'

export interface PromoteDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  app: string
  environments: string[]
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  capabilitiesByEnv: Record<string, { canWrite: boolean; canRead: boolean }>
  defaultSourceEnv?: string
  defaultTargetEnv?: string
  onStagePromote?: (targetEnv: string, updates: Record<string, string>) => void
}

type PromoteDiffStatus = 'added' | 'modified' | 'identical' | 'only_target'
type PromoteStatusFilter = 'all' | PromoteDiffStatus

interface PromoteDiffRow {
  key: string
  status: PromoteDiffStatus
  sourceValue?: string
  targetValue?: string
  promotable: boolean
}

function isProductionEnv(env: string): boolean {
  const lower = env.trim().toLowerCase()
  return lower === 'production' || lower === 'prod'
}

function maskValue(value: string): string {
  if (value.length === 0) return '(empty)'
  return '•'.repeat(Math.min(Math.max(value.length, 6), 24))
}

export function PromoteDrawer({
  open,
  onOpenChange,
  mount,
  app,
  environments,
  secretsByEnv,
  versionsByEnv,
  capabilitiesByEnv,
  defaultSourceEnv,
  defaultTargetEnv,
  onStagePromote,
}: PromoteDrawerProps) {
  const cleanMount = normalizeMountPath(mount)

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-w-4xl">
        {open ? (
          <PromoteDrawerBody
            key={`${cleanMount}:${app}:${defaultSourceEnv ?? ''}:${defaultTargetEnv ?? ''}`}
            cleanMount={cleanMount}
            app={app}
            environments={environments}
            secretsByEnv={secretsByEnv}
            versionsByEnv={versionsByEnv}
            capabilitiesByEnv={capabilitiesByEnv}
            defaultSourceEnv={defaultSourceEnv}
            defaultTargetEnv={defaultTargetEnv}
            onStagePromote={onStagePromote}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

interface PromoteDrawerBodyProps {
  cleanMount: string
  app: string
  environments: string[]
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  capabilitiesByEnv: Record<string, { canWrite: boolean; canRead: boolean }>
  defaultSourceEnv?: string
  defaultTargetEnv?: string
  onStagePromote?: (targetEnv: string, updates: Record<string, string>) => void
  onClose: () => void
}

function PromoteDrawerBody({
  cleanMount,
  app,
  environments,
  secretsByEnv,
  versionsByEnv,
  capabilitiesByEnv,
  defaultSourceEnv,
  defaultTargetEnv,
  onStagePromote,
  onClose,
}: PromoteDrawerBodyProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const initialSource =
    defaultSourceEnv && environments.includes(defaultSourceEnv)
      ? defaultSourceEnv
      : (environments[0] ?? '')
  const initialTarget =
    defaultTargetEnv &&
    environments.includes(defaultTargetEnv) &&
    defaultTargetEnv !== initialSource
      ? defaultTargetEnv
      : (environments.find((e) => e !== initialSource) ?? environments[0] ?? '')

  const [sourceEnv, setSourceEnv] = useState(initialSource)
  const [targetEnv, setTargetEnv] = useState(initialTarget)
  const [onlyDifferences, setOnlyDifferences] = useState(true)
  const [statusFilter, setStatusFilter] = useState<PromoteStatusFilter>('all')
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch] = useDebouncedValue(searchText, { wait: 150 })
  const [revealed, setRevealed] = useState(false)
  const [selectionByPair, setSelectionByPair] = useState<Record<string, Record<string, boolean>>>(
    {},
  )
  const [prodConfirmOpen, setProdConfirmOpen] = useState(false)
  const [casConflictMessage, setCasConflictMessage] = useState<string | null>(null)

  const pairKey = `${sourceEnv}=>${targetEnv}`
  const sourceCanRead = sourceEnv ? (capabilitiesByEnv[sourceEnv]?.canRead ?? true) : false
  const targetCanRead = targetEnv ? (capabilitiesByEnv[targetEnv]?.canRead ?? true) : false
  const targetCanWrite = targetEnv ? (capabilitiesByEnv[targetEnv]?.canWrite ?? false) : false

  const liveSourceQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, sourceEnv ? `${app}/${sourceEnv}` : ''),
    enabled: Boolean(sourceEnv && sourceCanRead),
  })
  const liveTargetQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, targetEnv ? `${app}/${targetEnv}` : ''),
    enabled: Boolean(targetEnv && targetCanRead),
  })

  const sourceSecrets = useMemo<Record<string, string>>(() => {
    if (!sourceEnv) return {}
    if (liveSourceQuery.data?.data) {
      const next: Record<string, string> = {}
      for (const [k, v] of Object.entries(liveSourceQuery.data.data)) {
        if (v !== null && v !== undefined) {
          next[k] = typeof v === 'string' ? v : JSON.stringify(v)
        }
      }
      return next
    }
    return secretsByEnv[sourceEnv] ?? {}
  }, [liveSourceQuery.data, secretsByEnv, sourceEnv])

  const targetSecrets = useMemo<Record<string, string>>(() => {
    if (!targetEnv) return {}
    if (liveTargetQuery.data?.data) {
      const next: Record<string, string> = {}
      for (const [k, v] of Object.entries(liveTargetQuery.data.data)) {
        if (v !== null && v !== undefined) {
          next[k] = typeof v === 'string' ? v : JSON.stringify(v)
        }
      }
      return next
    }
    return secretsByEnv[targetEnv] ?? {}
  }, [liveTargetQuery.data, secretsByEnv, targetEnv])

  const diffRows = useMemo<PromoteDiffRow[]>(() => {
    const allKeys = new Set([...Object.keys(sourceSecrets), ...Object.keys(targetSecrets)])
    const rows: PromoteDiffRow[] = []

    for (const key of [...allKeys].sort((a, b) => a.localeCompare(b))) {
      const inSource = key in sourceSecrets
      const inTarget = key in targetSecrets
      const sourceValue = sourceSecrets[key]
      const targetValue = targetSecrets[key]

      if (inSource && !inTarget) {
        rows.push({
          key,
          status: 'added',
          sourceValue,
          promotable: true,
        })
      } else if (inSource && inTarget && sourceValue !== targetValue) {
        rows.push({
          key,
          status: 'modified',
          sourceValue,
          targetValue,
          promotable: true,
        })
      } else if (inSource && inTarget) {
        rows.push({
          key,
          status: 'identical',
          sourceValue,
          targetValue,
          promotable: false,
        })
      } else {
        rows.push({
          key,
          status: 'only_target',
          targetValue,
          promotable: false,
        })
      }
    }

    return rows
  }, [sourceSecrets, targetSecrets])

  const pairOverrides = useMemo(() => selectionByPair[pairKey] ?? {}, [selectionByPair, pairKey])

  const counts = useMemo(() => {
    const map: Record<PromoteStatusFilter, number> = {
      all: diffRows.length,
      added: 0,
      modified: 0,
      identical: 0,
      only_target: 0,
    }
    for (const row of diffRows) {
      map[row.status]++
    }
    return map
  }, [diffRows])

  const promotableRows = useMemo(() => diffRows.filter((r) => r.promotable), [diffRows])

  const visibleRows = useMemo(() => {
    const needle = debouncedSearch.trim().toLowerCase()
    return diffRows.filter((row) => {
      if (onlyDifferences && row.status === 'identical') return false
      if (statusFilter !== 'all' && row.status !== statusFilter) return false
      if (!needle) return true
      if (row.key.toLowerCase().includes(needle)) return true
      if (revealed) {
        if (row.sourceValue?.toLowerCase().includes(needle)) return true
        if (row.targetValue?.toLowerCase().includes(needle)) return true
      }
      return false
    })
  }, [diffRows, onlyDifferences, statusFilter, debouncedSearch, revealed])

  const selectedUpdates = useMemo<Record<string, string>>(() => {
    const updates: Record<string, string> = {}
    for (const row of diffRows) {
      const isSelected = row.promotable && (pairOverrides[row.key] ?? true)
      if (isSelected && row.sourceValue !== undefined) {
        updates[row.key] = row.sourceValue
      }
    }
    return updates
  }, [diffRows, pairOverrides])

  const selectedCount = Object.keys(selectedUpdates).length
  const sameEnv = Boolean(sourceEnv && targetEnv && sourceEnv === targetEnv)
  const targetVersion = targetEnv
    ? (liveTargetQuery.data?.metadata.version ?? versionsByEnv[targetEnv] ?? 0)
    : 0
  const targetIsProd = isProductionEnv(targetEnv)

  function toggleKey(key: string, checked: boolean) {
    setSelectionByPair((prev) => ({
      ...prev,
      [pairKey]: {
        ...(prev[pairKey] ?? {}),
        [key]: checked,
      },
    }))
  }

  function handleSelectAllPromotable() {
    const nextPair: Record<string, boolean> = {}
    for (const row of promotableRows) {
      nextPair[row.key] = true
    }
    setSelectionByPair((prev) => ({ ...prev, [pairKey]: nextPair }))
  }

  function handleClearSelection() {
    const nextPair: Record<string, boolean> = {}
    for (const row of promotableRows) {
      nextPair[row.key] = false
    }
    setSelectionByPair((prev) => ({ ...prev, [pairKey]: nextPair }))
  }

  function handleSourceChange(val: string | null) {
    if (!val) return
    setSourceEnv(val)
    setCasConflictMessage(null)
  }

  function handleTargetChange(val: string | null) {
    if (!val) return
    setTargetEnv(val)
    setCasConflictMessage(null)
  }

  function handleSwapEnvs() {
    setSourceEnv(targetEnv)
    setTargetEnv(sourceEnv)
    setCasConflictMessage(null)
  }

  function handleStage() {
    if (
      !onStagePromote ||
      !targetEnv ||
      selectedCount === 0 ||
      sameEnv ||
      !targetCanWrite ||
      !targetCanRead
    )
      return
    onStagePromote(targetEnv, selectedUpdates)
    toast.success(
      `Staged ${selectedCount} key${selectedCount === 1 ? '' : 's'} into ${targetEnv} draft`,
    )
    onClose()
  }

  const commitMutation = useMutation({
    mutationFn: async () => {
      if (!targetEnv) throw new Error('Target environment is required')
      if (!targetCanRead) {
        throw new Error(
          `Read access on "${targetEnv}" is required to promote safely without overwriting unreadable keys.`,
        )
      }
      const targetPath = `${app}/${targetEnv}`
      const mergedData: Record<string, string> = {
        ...targetSecrets,
        ...selectedUpdates,
      }
      return client.writeKvSecret({
        mount: cleanMount,
        path: targetPath,
        data: mergedData,
        cas: targetVersion,
      })
    },
    onSuccess: async (result) => {
      const targetPath = `${app}/${targetEnv}`
      setCasConflictMessage(null)
      setProdConfirmOpen(false)
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, targetPath],
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(cleanMount, targetPath),
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvList(cleanMount, app),
        }),
      ])
      toast.success(
        `Promoted ${selectedCount} key${selectedCount === 1 ? '' : 's'} from ${sourceEnv} → ${targetEnv} (v${result.version})`,
      )
      onClose()
    },
    onError: async (err) => {
      setProdConfirmOpen(false)
      if (err instanceof OpenBaoError && err.isCasConflict) {
        const targetPath = `${app}/${targetEnv}`
        setCasConflictMessage(
          `CAS conflict on ${cleanMount}/${targetPath} (expected v${targetVersion}). Latest data has been refreshed — review differences and retry.`,
        )
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, targetPath],
          }),
          queryClient.invalidateQueries({
            queryKey: baoQueryKeys.kvMetadata(cleanMount, targetPath),
          }),
        ])
        toast.error('CAS conflict detected while promoting secrets')
        return
      }
      toast.error(err instanceof Error ? err.message : 'Failed to commit promotion')
    },
  })

  function handleCommitClick() {
    if (sameEnv || selectedCount === 0 || !targetCanWrite || !targetCanRead) return
    if (targetIsProd) {
      setProdConfirmOpen(true)
      return
    }
    commitMutation.mutate()
  }

  const sourceTone = sourceEnv ? envToneClass(sourceEnv) : null
  const targetTone = targetEnv ? envToneClass(targetEnv) : null

  return (
    <>
      <SheetHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-lg border border-accent/35 bg-accent-soft text-accent">
              <GitPullRequestArrow className="size-3.5" />
            </div>
            <SheetTitle>Diff &amp; Promote Environments</SheetTitle>
          </div>
          {targetEnv ? (
            <Badge variant="secondary" className="font-mono">
              target CAS v{targetVersion}
            </Badge>
          ) : null}
        </div>
        <SheetDescription className="font-mono text-[11px]">
          {cleanMount}/{app} · Select keys to promote from source into target environment
        </SheetDescription>
      </SheetHeader>

      <SheetBody className="flex flex-col gap-4 overflow-y-auto">
        {/* Environment Selector Row */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3 rounded-xl border border-hairline bg-canvas/60 p-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="promote-source-env">Source Environment</Label>
            <Select value={sourceEnv} onValueChange={handleSourceChange}>
              <SelectTrigger id="promote-source-env" className="font-mono text-xs">
                <SelectValue placeholder="Choose source" />
              </SelectTrigger>
              <SelectContent>
                {environments.map((env) => {
                  const tone = envToneClass(env)
                  return (
                    <SelectItem key={`src-${env}`} value={env}>
                      <span className="inline-flex items-center gap-2 font-mono text-xs">
                        <span className={cn('size-2 rounded-full', tone.dot)} />
                        {env}
                      </span>
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col items-center gap-1 pb-0.5">
            <Button
              size="icon-sm"
              variant="secondary"
              onClick={handleSwapEnvs}
              title="Swap source and target environments"
            >
              <ArrowLeftRight className="size-3.5" />
            </Button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="promote-target-env">Target Environment</Label>
              {targetIsProd ? (
                <Badge variant="danger" className="text-[10px]">
                  <ShieldAlert className="size-2.5" />
                  Production
                </Badge>
              ) : null}
            </div>
            <Select value={targetEnv} onValueChange={handleTargetChange}>
              <SelectTrigger id="promote-target-env" className="font-mono text-xs">
                <SelectValue placeholder="Choose target" />
              </SelectTrigger>
              <SelectContent>
                {environments.map((env) => {
                  const tone = envToneClass(env)
                  return (
                    <SelectItem key={`dst-${env}`} value={env}>
                      <span className="inline-flex items-center gap-2 font-mono text-xs">
                        <span className={cn('size-2 rounded-full', tone.dot)} />
                        {env}
                      </span>
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Warnings & Guardrails */}
        {sameEnv ? (
          <div className="flex items-center gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
            <AlertTriangle className="size-4 shrink-0" />
            <span>
              Source and target environments are identical. Pick two different environments.
            </span>
          </div>
        ) : null}

        {!sameEnv && !sourceCanRead ? (
          <div className="flex items-center gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
            <Lock className="size-4 shrink-0" />
            <span>
              Your token lacks read capability on <code className="font-mono">{sourceEnv}</code>.
            </span>
          </div>
        ) : null}

        {!sameEnv && targetEnv && !targetCanWrite ? (
          <div className="flex items-center gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
            <Lock className="size-4 shrink-0" />
            <span>
              Read-only policy on <code className="font-mono">{targetEnv}</code> — direct commit is
              disabled.
            </span>
          </div>
        ) : null}

        {casConflictMessage ? (
          <div className="flex items-start gap-2 rounded-xl border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>{casConflictMessage}</span>
          </div>
        ) : null}

        {/* Toolbar: Status Filters, Only Diffs, Search, Reveal */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas/60 p-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['all', 'All'],
                ['added', 'Added'],
                ['modified', 'Modified'],
                ['only_target', 'Target Only'],
                ['identical', 'Identical'],
              ] as const
            ).map(([status, label]) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setStatusFilter(status)
                  if (status === 'identical') setOnlyDifferences(false)
                }}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                  statusFilter === status
                    ? 'bg-surface-elevated text-fg shadow-xs'
                    : 'text-fg-muted hover:text-fg',
                )}
              >
                <span>{label}</span>
                <span className="font-mono text-[10px] text-fg-subtle tabular-nums">
                  {counts[status]}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-fg-muted select-none">
              <Switch
                size="sm"
                checked={onlyDifferences}
                onCheckedChange={(checked) => setOnlyDifferences(Boolean(checked))}
              />
              <span>Only differences</span>
            </label>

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

        {/* Search & Bulk Selection */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Filter keys…"
              className="h-8 pl-8 font-mono text-xs"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <span className="mr-1 font-mono text-[11px] text-fg-muted tabular-nums">
              {selectedCount}/{promotableRows.length} selected
            </span>
            <Button
              size="xs"
              variant="outline"
              onClick={handleSelectAllPromotable}
              disabled={promotableRows.length === 0 || sameEnv}
            >
              <CheckSquare className="size-3" />
              Select All
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={handleClearSelection}
              disabled={selectedCount === 0}
            >
              <Square className="size-3" />
              Clear
            </Button>
          </div>
        </div>

        {/* Diff Comparison Table */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-hairline bg-canvas/50">
          <div className="grid grid-cols-[28px_minmax(130px,1fr)_1fr_1fr] items-center gap-3 border-b border-hairline bg-surface-elevated/60 px-3 py-2 text-[11px] font-semibold tracking-wide text-fg-muted uppercase">
            <div />
            <div>Key</div>
            <div className="flex items-center gap-1.5 truncate">
              {sourceTone ? (
                <span className={cn('size-1.5 shrink-0 rounded-full', sourceTone.dot)} />
              ) : null}
              <span className="truncate font-mono">{sourceEnv || 'source'}</span>
            </div>
            <div className="flex items-center gap-1.5 truncate">
              {targetTone ? (
                <span className={cn('size-1.5 shrink-0 rounded-full', targetTone.dot)} />
              ) : null}
              <span className="truncate font-mono">{targetEnv || 'target'}</span>
            </div>
          </div>

          {visibleRows.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-fg-muted">
              {diffRows.length === 0
                ? 'Neither environment contains any keys yet.'
                : onlyDifferences && promotableRows.length === 0 && counts.only_target === 0
                  ? 'Environments are completely in sync.'
                  : 'No keys match your current filter.'}
            </div>
          ) : (
            <div className="flex-1 divide-y divide-hairline/60 overflow-y-auto">
              {visibleRows.map((row) => {
                const isChecked = row.promotable && (pairOverrides[row.key] ?? true)
                return (
                  <div
                    key={row.key}
                    className={cn(
                      'grid grid-cols-[28px_minmax(130px,1fr)_1fr_1fr] items-start gap-3 px-3 py-2.5 text-xs transition-colors',
                      row.status === 'added' && 'bg-success/8',
                      row.status === 'modified' && 'bg-warning/8',
                      row.status === 'only_target' && 'bg-info/6',
                      !row.promotable && 'opacity-75',
                    )}
                  >
                    <div className="pt-0.5">
                      <Checkbox
                        checked={isChecked}
                        disabled={!row.promotable || sameEnv}
                        onCheckedChange={(checked) => toggleKey(row.key, Boolean(checked))}
                        aria-label={`Select ${row.key} for promotion`}
                      />
                    </div>

                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="truncate font-mono font-medium text-fg" title={row.key}>
                        {row.key}
                      </span>
                      <div>
                        <PromoteStatusBadge status={row.status} />
                      </div>
                    </div>

                    <div className="min-w-0 rounded-md border border-hairline/60 bg-canvas/70 px-2.5 py-1.5 font-mono text-[11px] break-all whitespace-pre-wrap">
                      {row.sourceValue !== undefined ? (
                        <span
                          className={cn(
                            row.status === 'added'
                              ? 'text-success'
                              : row.status === 'modified'
                                ? 'text-accent'
                                : 'text-fg-muted',
                          )}
                        >
                          {revealed ? row.sourceValue || '(empty)' : maskValue(row.sourceValue)}
                        </span>
                      ) : (
                        <span className="italic text-fg-subtle">— absent —</span>
                      )}
                    </div>

                    <div className="min-w-0 rounded-md border border-hairline/60 bg-canvas/70 px-2.5 py-1.5 font-mono text-[11px] break-all whitespace-pre-wrap">
                      {row.targetValue !== undefined ? (
                        <span
                          className={cn(
                            row.status === 'modified' ? 'text-warning' : 'text-fg-muted',
                          )}
                        >
                          {revealed ? row.targetValue || '(empty)' : maskValue(row.targetValue)}
                        </span>
                      ) : (
                        <span className="italic text-fg-subtle">— absent —</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </SheetBody>

      {/* Footer Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline bg-surface-elevated/40 px-6 py-3.5">
        <div className="flex items-center gap-2 text-xs text-fg-muted">
          {sourceTone && targetTone && !sameEnv ? (
            <span className="inline-flex items-center gap-1.5 font-mono">
              <span className={sourceTone.text}>{sourceEnv}</span>
              <ArrowRight className="size-3.5 text-fg-subtle" />
              <span className={targetTone.text}>{targetEnv}</span>
            </span>
          ) : null}
          <span className="text-fg-subtle">·</span>
          <span className="tabular-nums">
            {selectedCount} key{selectedCount === 1 ? '' : 's'} queued
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onStagePromote ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={sameEnv || selectedCount === 0 || !targetCanWrite || !targetCanRead}
              onClick={handleStage}
            >
              <Layers className="size-3.5 text-accent" />
              Stage into Matrix
            </Button>
          ) : null}

          <Button
            size="sm"
            variant={targetIsProd ? 'destructive' : 'default'}
            disabled={
              sameEnv ||
              selectedCount === 0 ||
              !targetCanWrite ||
              !targetCanRead ||
              commitMutation.isPending
            }
            onClick={handleCommitClick}
          >
            {targetIsProd ? <ShieldAlert className="size-3.5" /> : <Send className="size-3.5" />}
            {commitMutation.isPending
              ? 'Promoting…'
              : `Commit Directly to ${targetEnv || 'Target'}`}
          </Button>
        </div>
      </div>

      {/* Production Confirmation Guardrail */}
      <AlertDialog open={prodConfirmOpen} onOpenChange={setProdConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-danger">
              <ShieldAlert className="size-4" />
              Confirm Production Promotion
            </AlertDialogTitle>
            <AlertDialogDescription>
              You are about to commit{' '}
              <strong className="font-mono text-fg">
                {selectedCount} key{selectedCount === 1 ? '' : 's'}
              </strong>{' '}
              from <code className="font-mono text-fg">{sourceEnv}</code> directly into{' '}
              <code className="font-mono text-danger">
                {cleanMount}/{app}/{targetEnv}
              </code>{' '}
              using CAS <code className="font-mono text-fg">v{targetVersion}</code>.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="max-h-40 overflow-y-auto rounded-lg border border-danger/25 bg-canvas/80 p-2.5 font-mono text-[11px]">
            {Object.keys(selectedUpdates).map((key) => (
              <div key={key} className="flex items-center justify-between py-0.5 text-fg">
                <span className="truncate">{key}</span>
                <Badge
                  variant={key in targetSecrets ? 'warning' : 'success'}
                  className="text-[9px]"
                >
                  {key in targetSecrets ? 'overwrite' : 'new'}
                </Badge>
              </div>
            ))}
          </div>

          <AlertDialogFooter>
            <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-xs font-medium text-fg hover:bg-surface-elevated">
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={commitMutation.isPending}
              onClick={() => commitMutation.mutate()}
            >
              <ShieldAlert className="size-3.5" />
              {commitMutation.isPending ? 'Committing…' : `Promote to ${targetEnv}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function PromoteStatusBadge({ status }: { status: PromoteDiffStatus }) {
  switch (status) {
    case 'added':
      return (
        <Badge variant="success" className="text-[10px]">
          + New in target
        </Badge>
      )
    case 'modified':
      return (
        <Badge variant="warning" className="text-[10px]">
          ~ Overwrite
        </Badge>
      )
    case 'only_target':
      return (
        <Badge variant="info" className="text-[10px]">
          Target only
        </Badge>
      )
    case 'identical':
      return (
        <Badge variant="outline" className="text-[10px]">
          = Identical
        </Badge>
      )
  }
}
