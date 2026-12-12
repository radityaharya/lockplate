import { Eye, EyeOff } from 'lucide-react'
import { Dot, EnvLabel, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { SecretImportDiffItem } from '@/lib/env-parser'
import { cn } from '@/lib/utils'

export type DiffFilter = 'all' | SecretImportDiffItem['status']

export function maskValue(value: string): string {
  if (value.length === 0) return '(empty)'
  return '•'.repeat(12)
}

export interface EnvImportDiffProps {
  targetEnv: string
  hasInput: boolean
  diffFilter: DiffFilter
  onDiffFilterChange: (filter: DiffFilter) => void
  diffCounts: Record<DiffFilter, number>
  visibleDiffItems: SecretImportDiffItem[]
  mutableDiffItems: SecretImportDiffItem[]
  excludedKeys: Set<string>
  onToggleExcludedKey: (key: string, include: boolean) => void
  onToggleAllChanges: (include: boolean) => void
  revealed: boolean
  onRevealedChange: (revealed: boolean) => void
}

export function EnvImportDiff({
  targetEnv,
  hasInput,
  diffFilter,
  onDiffFilterChange,
  diffCounts,
  visibleDiffItems,
  mutableDiffItems,
  excludedKeys,
  onToggleExcludedKey,
  onToggleAllChanges,
  revealed,
  onRevealedChange,
}: EnvImportDiffProps) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex h-8 max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-hairline bg-surface p-0.5 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_left,transparent,black_1.5rem)]">
          {(
            [
              ['all', 'All'],
              ['added', 'Added'],
              ['changed', 'Changed'],
              ['removed', 'Removed'],
              ['unchanged', 'Unchanged'],
            ] as const
          ).map(([status, label]) => (
            <button
              key={status}
              type="button"
              aria-pressed={diffFilter === status}
              onClick={() => onDiffFilterChange(status)}
              className={cn(
                'inline-flex h-full shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                diffFilter === status ? 'bg-surface-hover text-fg' : 'text-fg-muted hover:text-fg',
              )}
            >
              {label}
              <span className="font-mono text-2xs text-fg-subtle tabular-nums">
                {diffCounts[status]}
              </span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onRevealedChange(!revealed)}
            aria-pressed={revealed}
          >
            {revealed ? <EyeOff /> : <Eye />}
            {revealed ? 'Mask' : 'Reveal'}
          </Button>
        </div>
      </div>

      {/* Diff table (stacked rows under sm, like Compare) */}
      <div className="hidden sm:block">
        <div className="max-h-64 overflow-y-auto">
          <TableShell>
            <Table className="table-fixed">
              <THead>
                <tr>
                  <Th className="w-10">
                    {mutableDiffItems.length > 0 ? (
                      <Checkbox
                        checked={
                          mutableDiffItems.length > 0 &&
                          mutableDiffItems.every((i) => !excludedKeys.has(i.key))
                        }
                        onCheckedChange={(checked) => onToggleAllChanges(Boolean(checked))}
                        aria-label="Toggle all changes"
                      />
                    ) : null}
                  </Th>
                  <Th className="w-[26%]">Key</Th>
                  <Th className="w-32">Status</Th>
                  <Th>
                    <EnvLabel
                      env={targetEnv || 'env'}
                      className="text-xs font-medium text-fg-muted"
                    />
                  </Th>
                  <Th>Incoming</Th>
                </tr>
              </THead>
              <tbody>
                {!hasInput ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-sm text-fg-muted">
                      Paste or drop secrets above to preview the live diff against{' '}
                      <code className="font-mono text-fg">{targetEnv || 'target'}</code>.
                    </td>
                  </tr>
                ) : visibleDiffItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-sm text-fg-muted">
                      No keys match these filters.
                    </td>
                  </tr>
                ) : (
                  visibleDiffItems.map((item) => {
                    const isMutable = item.status !== 'unchanged'
                    const isIncluded = !excludedKeys.has(item.key)
                    return (
                      <Tr key={item.key} className={cn(isMutable && !isIncluded && 'opacity-45')}>
                        <Td>
                          {isMutable ? (
                            <Checkbox
                              checked={isIncluded}
                              onCheckedChange={(checked) =>
                                onToggleExcludedKey(item.key, Boolean(checked))
                              }
                              aria-label={`Include ${item.key}`}
                            />
                          ) : null}
                        </Td>
                        <Td className="truncate font-mono" title={item.key}>
                          {item.key}
                        </Td>
                        <Td>
                          <ImportStatusLabel status={item.status} />
                        </Td>
                        <Td
                          className="truncate font-mono"
                          title={revealed ? item.currentValue : undefined}
                        >
                          <DiffValue value={item.currentValue} revealed={revealed} />
                        </Td>
                        <Td
                          className="truncate font-mono"
                          title={revealed ? item.incomingValue : undefined}
                        >
                          <DiffValue value={item.incomingValue} revealed={revealed} />
                        </Td>
                      </Tr>
                    )
                  })
                )}
              </tbody>
            </Table>
          </TableShell>
        </div>
      </div>

      <div className="space-y-2 sm:hidden">
        {!hasInput ? (
          <p className="px-1 py-6 text-sm text-fg-muted">
            Paste or drop secrets above to preview the live diff against{' '}
            <code className="font-mono text-fg">{targetEnv || 'target'}</code>.
          </p>
        ) : visibleDiffItems.length === 0 ? (
          <p className="px-1 py-6 text-sm text-fg-muted">No keys match these filters.</p>
        ) : (
          visibleDiffItems.map((item) => {
            const isMutable = item.status !== 'unchanged'
            const isIncluded = !excludedKeys.has(item.key)
            return (
              <div
                key={item.key}
                className={cn(
                  'rounded-lg border border-hairline bg-row px-3 py-3',
                  isMutable && !isIncluded && 'opacity-45',
                )}
              >
                <div className="flex items-center gap-2.5">
                  {isMutable ? (
                    <Checkbox
                      checked={isIncluded}
                      onCheckedChange={(checked) => onToggleExcludedKey(item.key, Boolean(checked))}
                      aria-label={`Include ${item.key}`}
                    />
                  ) : null}
                  <span className="min-w-0 flex-1 font-mono text-sm break-all" title={item.key}>
                    {item.key}
                  </span>
                  <ImportStatusLabel status={item.status} />
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-fg-muted">Current</p>
                    <p
                      className="mt-1 truncate font-mono text-sm"
                      title={revealed ? item.currentValue : undefined}
                    >
                      <DiffValue value={item.currentValue} revealed={revealed} />
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-fg-muted">Incoming</p>
                    <p
                      className="mt-1 truncate font-mono text-sm"
                      title={revealed ? item.incomingValue : undefined}
                    >
                      <DiffValue value={item.incomingValue} revealed={revealed} />
                    </p>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </>
  )
}

export function DiffValue({ value, revealed }: { value: string | undefined; revealed: boolean }) {
  if (value === undefined) return <span className="text-fg-subtle">—</span>
  if (!revealed) return <span className="text-fg-subtle">{maskValue(value)}</span>
  return <span>{value === '' ? '(empty)' : value}</span>
}

const STATUS_META: Record<SecretImportDiffItem['status'], { label: string; dot: string }> = {
  added: { label: 'Added', dot: 'bg-success' },
  changed: { label: 'Changed', dot: 'bg-warning' },
  removed: { label: 'Removed', dot: 'bg-danger' },
  unchanged: { label: 'Unchanged', dot: 'bg-fg-subtle' },
}

export function ImportStatusLabel({ status }: { status: SecretImportDiffItem['status'] }) {
  const meta = STATUS_META[status]
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
      <Dot className={meta.dot} />
      {meta.label}
    </span>
  )
}
