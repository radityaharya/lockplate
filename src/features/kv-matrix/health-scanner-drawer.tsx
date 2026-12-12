import { Fragment, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { EnvLabel } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
import { Table, TableShell, THead, Th, Tr, Td } from '@/components/layout/page'
import { cn } from '@/lib/utils'

import type { SecretMatrixRow } from './matrix-builder'
import { analyzeMatrixHealth, type HealthSeverity } from './health-analyzer'

export { analyzeMatrixHealth } from './health-analyzer'
export type {
  HealthAnalysis,
  HealthCategory,
  HealthCounts,
  HealthFinding,
  HealthSeverity,
} from './health-analyzer'

export interface InsightsPanelProps {
  environments: readonly string[]
  rows: readonly SecretMatrixRow[]
  pending?: boolean
  onSelectKey: (key: string, env?: string) => void
  onOpenCompare: (opts?: { defaultSourceEnv?: string; defaultTargetEnv?: string }) => void
}

const SEVERITY_GROUPS: Array<{ id: HealthSeverity; label: string; dot: string }> = [
  { id: 'critical', label: 'Critical', dot: 'bg-danger' },
  { id: 'high', label: 'High', dot: 'bg-warning' },
  { id: 'medium', label: 'Medium', dot: 'bg-warning' },
  { id: 'low', label: 'Low', dot: 'bg-fg-subtle' },
]

export function InsightsPanel({
  environments,
  rows,
  pending,
  onSelectKey,
  onOpenCompare,
}: InsightsPanelProps) {
  const analysis = useMemo(() => analyzeMatrixHealth(environments, rows), [environments, rows])
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const toggleExpanded = (id: string) => setExpandedId((prev) => (prev === id ? null : id))

  if (pending) {
    return (
      <div className="space-y-2" aria-busy="true">
        <p className="text-sm text-fg-subtle">Scanning…</p>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-10 animate-pulse rounded-md bg-surface" />
        ))}
      </div>
    )
  }

  const total = analysis.findings.length
  const severitySummary = (
    [
      ['critical', analysis.counts.critical],
      ['high', analysis.counts.high],
      ['medium', analysis.counts.medium],
      ['low', analysis.counts.low],
    ] as const
  )
    .filter(([, count]) => count > 0)
    .map(([label, count]) => `${count} ${label}`)
    .join(' · ')
  return (
    <div className="space-y-6">
      <p className="text-sm text-fg-muted">
        {total === 0
          ? 'No issues found across these environments.'
          : `${total} ${total === 1 ? 'issue' : 'issues'} · ${severitySummary}`}
      </p>
      {total > 0 ? (
        <>
          <div className="hidden sm:block">
            <TableShell>
              <Table className="table-fixed">
                <THead>
                  <tr>
                    <Th className="w-10" aria-label="Severity" />
                    <Th className="w-64">Key</Th>
                    <Th>Finding</Th>
                    <Th className="w-56">Environments</Th>
                    <Th className="w-44 text-right">Action</Th>
                  </tr>
                </THead>
                <tbody>
                  {SEVERITY_GROUPS.map((group) => {
                    const items = analysis.findings.filter((f) => f.severity === group.id)
                    if (items.length === 0) return null
                    return (
                      <Fragment key={group.id}>
                        <tr className="h-9 border-t border-hairline bg-surface-elevated">
                          <td colSpan={5} className="px-3 text-sm font-medium text-fg">
                            {group.label}
                            <span className="ml-2 text-xs text-fg-subtle tabular-nums">
                              {items.length}
                            </span>
                          </td>
                        </tr>
                        {items.map((finding) => {
                          const expanded = expandedId === finding.id
                          return (
                            <Tr
                              key={finding.id}
                              interactive={false}
                              className={cn('cursor-pointer', !expanded && 'h-13')}
                              onClick={() => toggleExpanded(finding.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  toggleExpanded(finding.id)
                                }
                              }}
                              tabIndex={0}
                              aria-expanded={expanded}
                            >
                              <Td>
                                <span
                                  className={cn('inline-block size-1.5 rounded-full', group.dot)}
                                  title={group.label}
                                />
                              </Td>
                              <Td className="truncate font-mono text-sm" title={finding.key}>
                                {finding.key}
                              </Td>
                              <Td title={`${finding.description} ${finding.recommendation}`}>
                                <span className="block truncate text-sm text-fg">
                                  {finding.title}
                                </span>
                                {expanded ? (
                                  <>
                                    <span className="block text-xs text-fg-muted">
                                      {finding.description}
                                    </span>
                                    <span className="mt-0.5 block text-xs text-fg-muted">
                                      {finding.recommendation}
                                    </span>
                                  </>
                                ) : (
                                  <span className="block truncate text-xs text-fg-muted">
                                    {finding.description}
                                  </span>
                                )}
                              </Td>
                              <Td>
                                <span className="flex flex-wrap gap-x-3 gap-y-1">
                                  {finding.environments.map((env) => (
                                    <EnvLabel key={env} env={env} className="text-xs" />
                                  ))}
                                </span>
                              </Td>
                              <Td className="text-right">
                                {finding.suggestedPromote ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="pr-0"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onOpenCompare({
                                        defaultSourceEnv: finding.suggestedPromote?.sourceEnv,
                                        defaultTargetEnv: finding.suggestedPromote?.targetEnv,
                                      })
                                    }}
                                  >
                                    Review in Compare
                                    <ChevronRight className="size-3.5" />
                                  </Button>
                                ) : (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="pr-0"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onSelectKey(finding.key, finding.environments[0])
                                    }}
                                  >
                                    {finding.environments[0]
                                      ? `Set in ${finding.environments[0]}`
                                      : 'Open key'}
                                    <ChevronRight className="size-3.5" />
                                  </Button>
                                )}
                              </Td>
                            </Tr>
                          )
                        })}
                      </Fragment>
                    )
                  })}
                </tbody>
              </Table>
            </TableShell>
          </div>

          <div className="space-y-4 sm:hidden">
            {SEVERITY_GROUPS.map((group) => {
              const items = analysis.findings.filter((f) => f.severity === group.id)
              if (items.length === 0) return null
              return (
                <section key={group.id} className="space-y-2">
                  <h3 className="text-sm font-medium text-fg">
                    {group.label}
                    <span className="ml-2 text-xs text-fg-subtle tabular-nums">{items.length}</span>
                  </h3>
                  <div className="space-y-2">
                    {items.map((finding) => {
                      const expanded = expandedId === finding.id
                      return (
                        <div
                          key={finding.id}
                          className="cursor-pointer space-y-1.5 rounded-lg border border-hairline bg-row px-3 py-3"
                          onClick={() => toggleExpanded(finding.id)}
                          aria-expanded={expanded}
                        >
                          <p className="flex items-start gap-2">
                            <span
                              className={cn(
                                'mt-1.5 inline-block size-1.5 shrink-0 rounded-full',
                                group.dot,
                              )}
                              title={group.label}
                            />
                            <span className="min-w-0 flex-1 font-mono text-sm break-all">
                              {finding.key}
                            </span>
                          </p>
                          <p className="text-sm text-fg">{finding.title}</p>
                          {expanded ? (
                            <>
                              <p
                                className="text-xs text-fg-muted"
                                title={`${finding.description} ${finding.recommendation}`}
                              >
                                {finding.description}
                              </p>
                              <p className="text-xs text-fg-muted">{finding.recommendation}</p>
                            </>
                          ) : (
                            <p
                              className="text-xs text-fg-muted line-clamp-2"
                              title={`${finding.description} ${finding.recommendation}`}
                            >
                              {finding.description}
                            </p>
                          )}
                          <p className="flex flex-wrap gap-x-3 gap-y-1">
                            {finding.environments.map((env) => (
                              <EnvLabel key={env} env={env} className="text-xs" />
                            ))}
                          </p>
                          {finding.suggestedPromote ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="-ml-2"
                              onClick={(e) => {
                                e.stopPropagation()
                                onOpenCompare({
                                  defaultSourceEnv: finding.suggestedPromote?.sourceEnv,
                                  defaultTargetEnv: finding.suggestedPromote?.targetEnv,
                                })
                              }}
                            >
                              Review in Compare <ChevronRight className="size-3.5" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="-ml-2"
                              onClick={(e) => {
                                e.stopPropagation()
                                onSelectKey(finding.key, finding.environments[0])
                              }}
                            >
                              {finding.environments[0]
                                ? `Set in ${finding.environments[0]}`
                                : 'Open key'}{' '}
                              <ChevronRight className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        </>
      ) : null}
    </div>
  )
}

/** Backwards-compatible alias. */
export const HealthScannerDrawer = InsightsPanel
export type HealthScannerDrawerProps = InsightsPanelProps
