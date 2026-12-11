import { useMemo, useState } from 'react'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Eye, EyeOff, Search } from 'lucide-react'
import { toast } from 'sonner'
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
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries } from '@/lib/openbao/queries'
import { Dot, EnvLabel, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { cn, normalizeMountPath } from '@/lib/utils'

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
  return '••••••••••••'
}

export interface ComparePanelProps {
  mount: string
  app: string
  environments: string[]
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  capabilitiesByEnv: Record<string, { canWrite: boolean; canRead: boolean }>
  defaultSourceEnv?: string
  defaultTargetEnv?: string
  sourceEnv?: string
  targetEnv?: string
  onSourceTargetChange?: (source: string, target: string) => void
  onStagePromote?: (targetEnv: string, updates: Record<string, string>) => void
}

export function ComparePanel(props: ComparePanelProps) {
  const cleanMount = normalizeMountPath(props.mount)
  return (
    <PromoteDrawerBody
      key={`${cleanMount}:${props.app}`}
      cleanMount={cleanMount}
      app={props.app}
      environments={props.environments}
      secretsByEnv={props.secretsByEnv}
      versionsByEnv={props.versionsByEnv}
      capabilitiesByEnv={props.capabilitiesByEnv}
      defaultSourceEnv={props.defaultSourceEnv}
      defaultTargetEnv={props.defaultTargetEnv}
      controlledSourceEnv={props.sourceEnv}
      controlledTargetEnv={props.targetEnv}
      onEnvPairChange={props.onSourceTargetChange}
      onStagePromote={props.onStagePromote}
      onClose={() => {}}
    />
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
  controlledSourceEnv?: string
  controlledTargetEnv?: string
  onEnvPairChange?: (source: string, target: string) => void
}

function PromoteDrawerBody({
  cleanMount,
  app,
  environments,
  secretsByEnv,
  versionsByEnv: _versionsByEnv,
  capabilitiesByEnv,
  defaultSourceEnv,
  defaultTargetEnv,
  onStagePromote,
  onClose,
  controlledSourceEnv,
  controlledTargetEnv,
  onEnvPairChange,
}: PromoteDrawerBodyProps) {
  const client = useOpenBaoClient()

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

  const [sourceEnvInternal, setSourceEnvInternal] = useState(initialSource)
  const [targetEnvInternal, setTargetEnvInternal] = useState(initialTarget)
  const sourceEnv = controlledSourceEnv ?? sourceEnvInternal
  const targetEnv = controlledTargetEnv ?? targetEnvInternal
  const setSourceEnv = (v: string) => {
    setSourceEnvInternal(v)
    onEnvPairChange?.(v, targetEnv)
  }
  const setTargetEnv = (v: string) => {
    setTargetEnvInternal(v)
    onEnvPairChange?.(sourceEnv, v)
  }
  const [statusFilter, setStatusFilter] = useState<PromoteStatusFilter>('all')
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch] = useDebouncedValue(searchText, { wait: 150 })
  const [revealed, setRevealed] = useState(false)
  const [selectionByPair, setSelectionByPair] = useState<Record<string, Record<string, boolean>>>(
    {},
  )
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
      if (statusFilter !== 'all' && row.status !== statusFilter) return false
      if (!needle) return true
      if (row.key.toLowerCase().includes(needle)) return true
      if (revealed) {
        if (row.sourceValue?.toLowerCase().includes(needle)) return true
        if (row.targetValue?.toLowerCase().includes(needle)) return true
      }
      return false
    })
  }, [diffRows, statusFilter, debouncedSearch, revealed])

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

  const segments: Array<[PromoteStatusFilter, string]> = [
    ['all', 'All'],
    ['added', `Only in ${sourceEnv || 'source'}`],
    ['modified', 'Differs'],
    ['only_target', `Only in ${targetEnv || 'target'}`],
    ['identical', 'Same'],
  ]
  const blocked = sameEnv || !targetCanWrite || !targetCanRead
  const notice = sameEnv
    ? 'Pick two different environments.'
    : !sourceCanRead
      ? `Your token can't read ${sourceEnv}.`
      : targetEnv && !targetCanWrite
        ? `Your token can't write to ${targetEnv}. You can compare but not stage.`
        : casConflictMessage

  return (
    <div className="flex flex-col gap-4">
      {/* Env pair */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex w-full flex-col gap-1.5 sm:w-56">
          <Label htmlFor="promote-source-env">From</Label>
          <EnvSelect
            id="promote-source-env"
            value={sourceEnv}
            onChange={handleSourceChange}
            environments={environments}
          />
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleSwapEnvs}
          aria-label="Swap source and target environments"
          title="Swap"
        >
          <ArrowLeftRight />
        </Button>
        <div className="flex w-full flex-col gap-1.5 sm:w-56">
          <Label htmlFor="promote-target-env">To</Label>
          <EnvSelect
            id="promote-target-env"
            value={targetEnv}
            onChange={handleTargetChange}
            environments={environments}
          />
        </div>
      </div>

      {notice ? (
        <p
          className={cn('text-sm', casConflictMessage && !sameEnv ? 'text-danger' : 'text-warning')}
        >
          {notice}
        </p>
      ) : null}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter keys"
            className="pl-8"
            aria-label="Filter keys"
          />
        </div>
        <div className="inline-flex h-8 max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-hairline bg-surface p-0.5">
          {segments.map(([status, label]) => (
            <button
              key={status}
              type="button"
              aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}
              className={cn(
                'inline-flex h-full cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                statusFilter === status
                  ? 'bg-surface-hover text-fg'
                  : 'text-fg-muted hover:text-fg',
              )}
            >
              {label}
              <span className="font-mono text-2xs text-fg-subtle tabular-nums">
                {counts[status]}
              </span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setRevealed((r) => !r)}
            aria-pressed={revealed}
          >
            {revealed ? <EyeOff /> : <Eye />}
            {revealed ? 'Mask' : 'Reveal'}
          </Button>
          <Button onClick={handleStage} disabled={blocked || selectedCount === 0}>
            Stage {selectedCount} change{selectedCount === 1 ? '' : 's'} to {targetEnv || 'target'}
          </Button>
        </div>
        {targetIsProd && selectedCount > 0 && !blocked ? (
          <p className="w-full text-xs text-fg-muted">
            Changes to production are reviewed in the staged-changes bar before commit.
          </p>
        ) : null}
      </div>

      {/* Diff table (stacked rows under 640px) */}
      <div className="hidden sm:block">
        <TableShell>
          <Table className="table-fixed">
            <THead>
              <tr>
                <Th className="w-10 pr-0">
                  <Checkbox
                    aria-label="Select all promotable keys"
                    checked={selectedCount > 0 && selectedCount === promotableRows.length}
                    indeterminate={selectedCount > 0 && selectedCount < promotableRows.length}
                    disabled={promotableRows.length === 0 || sameEnv}
                    onCheckedChange={(checked) =>
                      checked ? handleSelectAllPromotable() : handleClearSelection()
                    }
                  />
                </Th>
                <Th className="w-[30%]">Key</Th>
                <Th>
                  <EnvLabel
                    env={sourceEnv || 'source'}
                    className="text-xs font-medium text-fg-muted"
                  />
                </Th>
                <Th>
                  <EnvLabel
                    env={targetEnv || 'target'}
                    className="text-xs font-medium text-fg-muted"
                  />
                </Th>
                <Th className="w-40">Status</Th>
              </tr>
            </THead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-10 text-center text-sm text-fg-muted">
                    {diffRows.length === 0
                      ? 'Both environments are empty.'
                      : 'No keys match these filters.'}
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const isSelected = row.promotable && (pairOverrides[row.key] ?? true)
                  return (
                    <Tr key={row.key} className={cn(!row.promotable && 'text-fg-muted')}>
                      <Td className="pr-0">
                        {row.promotable ? (
                          <Checkbox
                            aria-label={`Promote ${row.key}`}
                            checked={isSelected}
                            disabled={sameEnv}
                            onCheckedChange={(checked) => toggleKey(row.key, Boolean(checked))}
                          />
                        ) : (
                          <Checkbox
                            aria-label={`${row.key} cannot be promoted`}
                            checked={false}
                            disabled
                          />
                        )}
                      </Td>
                      <Td className="truncate font-mono" title={row.key}>
                        {row.key}
                      </Td>
                      <Td
                        className="truncate font-mono"
                        title={revealed ? row.sourceValue : undefined}
                      >
                        <DiffValue value={row.sourceValue} revealed={revealed} />
                      </Td>
                      <Td
                        className="truncate font-mono"
                        title={revealed ? row.targetValue : undefined}
                      >
                        <DiffValue value={row.targetValue} revealed={revealed} />
                      </Td>
                      <Td>
                        <StatusLabel
                          status={row.status}
                          sourceEnv={sourceEnv}
                          targetEnv={targetEnv}
                        />
                      </Td>
                    </Tr>
                  )
                })
              )}
            </tbody>
          </Table>
        </TableShell>
      </div>

      <div className="space-y-2 sm:hidden">
        {visibleRows.length === 0 ? (
          <p className="px-1 py-6 text-sm text-fg-muted">
            {diffRows.length === 0
              ? 'Both environments are empty.'
              : 'No keys match these filters.'}
          </p>
        ) : (
          visibleRows.map((row) => {
            const isSelected = row.promotable && (pairOverrides[row.key] ?? true)
            return (
              <div key={row.key} className="rounded-lg border border-hairline bg-row px-3 py-3">
                <div className="flex items-center gap-2.5">
                  {row.promotable ? (
                    <Checkbox
                      aria-label={`Promote ${row.key}`}
                      checked={isSelected}
                      disabled={sameEnv}
                      onCheckedChange={(checked) => toggleKey(row.key, Boolean(checked))}
                    />
                  ) : (
                    <Checkbox
                      aria-label={`${row.key} cannot be promoted`}
                      checked={false}
                      disabled
                    />
                  )}
                  <span className="min-w-0 flex-1 font-mono text-sm break-all" title={row.key}>
                    {row.key}
                  </span>
                  <StatusLabel status={row.status} sourceEnv={sourceEnv} targetEnv={targetEnv} />
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <EnvLabel env={sourceEnv || 'source'} className="text-xs text-fg-muted" />
                    <p
                      className="mt-1 truncate font-mono text-sm"
                      title={revealed ? row.sourceValue : undefined}
                    >
                      <DiffValue value={row.sourceValue} revealed={revealed} />
                    </p>
                  </div>
                  <div className="min-w-0">
                    <EnvLabel env={targetEnv || 'target'} className="text-xs text-fg-muted" />
                    <p
                      className="mt-1 truncate font-mono text-sm"
                      title={revealed ? row.targetValue : undefined}
                    >
                      <DiffValue value={row.targetValue} revealed={revealed} />
                    </p>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

function EnvSelect({
  id,
  value,
  onChange,
  environments,
}: {
  id: string
  value: string
  onChange: (v: string | null) => void
  environments: string[]
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue placeholder="Choose environment">
          {value ? <EnvLabel env={value} /> : null}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {environments.map((env) => (
          <SelectItem key={env} value={env}>
            <EnvLabel env={env} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function DiffValue({ value, revealed }: { value: string | undefined; revealed: boolean }) {
  if (value === undefined) return <span className="text-fg-subtle">—</span>
  if (!revealed) return <span className="text-fg-subtle">{maskValue(value)}</span>
  return <span>{value === '' ? '(empty)' : value}</span>
}

const STATUS_META: Record<PromoteDiffStatus, { label?: string; dot: string }> = {
  added: { dot: 'bg-success' },
  modified: { label: 'Differs', dot: 'bg-warning' },
  identical: { label: 'Same', dot: 'bg-fg-subtle' },
  only_target: { dot: 'bg-fg-subtle' },
}

function StatusLabel({
  status,
  sourceEnv,
  targetEnv,
}: {
  status: PromoteDiffStatus
  sourceEnv: string
  targetEnv: string
}) {
  const meta = STATUS_META[status]
  const label =
    status === 'added'
      ? `Only in ${sourceEnv || 'source'}`
      : status === 'only_target'
        ? `Only in ${targetEnv || 'target'}`
        : meta.label
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
      <Dot className={meta.dot} />
      {label}
    </span>
  )
}
