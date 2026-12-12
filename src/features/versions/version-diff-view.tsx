import { useMemo, useState } from 'react'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { AlertTriangle, ArrowLeftRight, Eye, EyeOff, GitCompare, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import {
  buildVersionDiff,
  countDiffs,
  DiffStatusBadge,
  filterDiffRows,
  maskValue,
  type DiffFilter,
  type ParsedVersionRow,
} from './version-types'

export interface VersionDiffViewProps {
  versions: ParsedVersionRow[]
  versionA?: number
  versionB?: number
  onSelectA: (version: number) => void
  onSelectB: (version: number) => void
  onSwap: () => void
  dataA: Record<string, string>
  dataB: Record<string, string>
  isDiffLoading: boolean
}

export function VersionDiffView({
  versions,
  versionA,
  versionB,
  onSelectA,
  onSelectB,
  onSwap,
  dataA,
  dataB,
  isDiffLoading,
}: VersionDiffViewProps) {
  const [diffFilter, setDiffFilter] = useState<DiffFilter>('all')
  const [searchText, setSearchText] = useState('')
  const [debouncedSearch] = useDebouncedValue(searchText, { wait: 150 })
  const [revealed, setRevealed] = useState(false)

  const versionAMeta =
    versionA !== undefined ? versions.find((v) => v.version === versionA) : undefined
  const versionBMeta =
    versionB !== undefined ? versions.find((v) => v.version === versionB) : undefined

  const diffRows = useMemo(() => buildVersionDiff(dataA, dataB), [dataA, dataB])
  const diffCounts = useMemo(() => countDiffs(diffRows), [diffRows])
  const filteredDiffRows = useMemo(
    () => filterDiffRows(diffRows, diffFilter, debouncedSearch, revealed),
    [diffRows, diffFilter, debouncedSearch, revealed],
  )

  return (
    <section className="flex min-h-0 flex-1 flex-col space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-medium text-fg">
          <GitCompare className="size-3.5 text-info" />
          Diff
        </h3>

        {/* Version A vs B Dropdowns */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-info/15 px-1.5 py-0.5 font-mono text-2xs font-semibold text-info">
              A
            </span>
            <Select
              value={versionA !== undefined ? String(versionA) : ''}
              onValueChange={(val) => {
                if (val) onSelectA(Number.parseInt(val, 10))
              }}
              disabled={versions.length === 0}
            >
              <SelectTrigger className="h-7 w-32 font-mono text-xs">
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
            onClick={onSwap}
            disabled={versionA === undefined || versionB === undefined}
            title="Swap versions A and B"
          >
            <ArrowLeftRight className="size-3.5" />
          </Button>

          <div className="flex items-center gap-1.5">
            <span className="rounded bg-accent/15 px-1.5 py-0.5 font-mono text-2xs font-semibold text-accent">
              B
            </span>
            <Select
              value={versionB !== undefined ? String(versionB) : ''}
              onValueChange={(val) => {
                if (val) onSelectB(Number.parseInt(val, 10))
              }}
              disabled={versions.length === 0}
            >
              <SelectTrigger className="h-7 w-32 font-mono text-xs">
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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas p-2">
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
                'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-2xs font-medium transition-colors',
                diffFilter === key ? 'bg-surface-elevated text-fg ' : 'text-fg-muted hover:text-fg',
              )}
            >
              <span>{label}</span>
              <span className="font-mono text-2xs text-fg-subtle tabular-nums">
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
              className="h-7 pl-8 font-mono text-xs"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-2xs text-fg-muted select-none">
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
        <div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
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
      <div className="overflow-hidden rounded-lg border border-hairline bg-canvas">
        <div className="grid grid-cols-[minmax(140px,1.1fr)_1fr_1fr] border-b border-hairline bg-surface-elevated px-3 py-2 text-2xs font-medium text-fg-muted">
          <div>Key</div>
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-info/15 px-1 font-mono text-2xs text-info">A</span>
            <span className="font-mono">{versionA !== undefined ? `v${versionA}` : '—'}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-accent/15 px-1 font-mono text-2xs text-accent">B</span>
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

                <div className="min-w-0 rounded-md border border-hairline/60 bg-canvas px-2.5 py-1.5 font-mono text-2xs break-all whitespace-pre-wrap">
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

                <div className="min-w-0 rounded-md border border-hairline/60 bg-canvas px-2.5 py-1.5 font-mono text-2xs break-all whitespace-pre-wrap">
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
  )
}
