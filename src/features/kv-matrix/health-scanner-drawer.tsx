import { Fragment, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { EnvLabel } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
import { Table, TableShell, THead, Th, Tr, Td } from '@/components/layout/page'
import { cn } from '@/lib/utils'

import { isProductionEnv, type SecretMatrixRow } from './matrix-builder'

export type HealthSeverity = 'critical' | 'high' | 'medium' | 'low'
export type HealthCategory = 'reuse' | 'missing_prod' | 'weak_secret' | 'hygiene'

export interface HealthFinding {
  id: string
  severity: HealthSeverity
  category: HealthCategory
  key: string
  title: string
  description: string
  environments: string[]
  recommendation: string
  suggestedPromote?: {
    sourceEnv: string
    targetEnv: string
  }
}

export interface HealthCounts {
  critical: number
  high: number
  medium: number
  low: number
}

export interface HealthAnalysis {
  score: number
  counts: HealthCounts
  findings: HealthFinding[]
}

const SENSITIVE_KEY_PATTERN = /secret|key|token|pass|pwd|dsn|auth|private/i
const WEAK_VALUE_PATTERN = /^(dev_|test_|mock|changeme|todo|example|placeholder|password)/i
const MIN_SENSITIVE_LENGTH = 12

const SEVERITY_ORDER: Record<HealthSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
}

function isStagingEnv(env: string): boolean {
  const lower = env.trim().toLowerCase()
  return lower === 'staging' || lower === 'stg'
}

function isPublicCertOrKey(value: string): boolean {
  return (
    value.includes('-----BEGIN PUBLIC KEY-----') ||
    value.includes('-----BEGIN RSA PUBLIC KEY-----') ||
    value.includes('-----BEGIN CERTIFICATE-----')
  )
}

function isTrivialBooleanLiteral(value: string): boolean {
  const lower = value.trim().toLowerCase()
  return lower === 'true' || lower === 'false'
}

function pickPreferredSourceEnv(presentNonProdEnvs: readonly string[]): string | undefined {
  const staging = presentNonProdEnvs.find((env) => isStagingEnv(env))
  if (staging) return staging
  const qa = presentNonProdEnvs.find((env) => env.trim().toLowerCase() === 'qa')
  if (qa) return qa
  return presentNonProdEnvs[0]
}

function analyzeMatrixHealthInternal(
  environments: readonly string[],
  rows: readonly SecretMatrixRow[],
): HealthAnalysis {
  const findings: HealthFinding[] = []
  const prodEnvs = environments.filter((env) => isProductionEnv(env))
  const nonProdEnvs = environments.filter((env) => !isProductionEnv(env))
  const sensitiveCheckEnvs = environments.filter((env) => isProductionEnv(env) || isStagingEnv(env))

  for (const row of rows) {
    // 1. Critical (`reuse`): identical non-empty sensitive value reused between prod and non-prod
    if (prodEnvs.length > 0 && nonProdEnvs.length > 0) {
      for (const prodEnv of prodEnvs) {
        const prodCell = row.cells[prodEnv]
        const prodVal = prodCell?.exists ? prodCell.effectiveValue : undefined
        if (prodVal === undefined) continue

        const trimmedProdVal = prodVal.trim()
        if (
          trimmedProdVal.length === 0 ||
          isTrivialBooleanLiteral(trimmedProdVal) ||
          isPublicCertOrKey(prodVal)
        ) {
          continue
        }

        const matchedNonProd: string[] = []
        for (const nonProdEnv of nonProdEnvs) {
          const nonProdCell = row.cells[nonProdEnv]
          if (nonProdCell?.exists && nonProdCell.effectiveValue === prodVal) {
            matchedNonProd.push(nonProdEnv)
          }
        }

        if (matchedNonProd.length > 0) {
          findings.push({
            id: `${row.key}:reuse:${prodEnv}`,
            severity: 'critical',
            category: 'reuse',
            key: row.key,
            title: 'Production secret reused in non-production',
            description: `Identical value shared between ${prodEnv} and ${matchedNonProd.join(', ')}. Compromise of lower environments exposes production.`,
            environments: [prodEnv, ...matchedNonProd],
            recommendation:
              'Rotate this credential in production immediately and assign isolated values per environment.',
          })
        }
      }
    }

    // 2. High (`missing_prod`): key present in non-prod and missing in production/prod
    if (prodEnvs.length > 0 && nonProdEnvs.length > 0) {
      const presentNonProd = nonProdEnvs.filter((env) => Boolean(row.cells[env]?.exists))
      if (presentNonProd.length > 0) {
        const preferredSource = pickPreferredSourceEnv(presentNonProd)
        for (const prodEnv of prodEnvs) {
          const prodExists = Boolean(row.cells[prodEnv]?.exists)
          if (!prodExists) {
            findings.push({
              id: `${row.key}:missing_prod:${prodEnv}`,
              severity: 'high',
              category: 'missing_prod',
              key: row.key,
              title: `Missing in ${prodEnv}`,
              description: `Defined in ${presentNonProd.join(', ')} but absent in ${prodEnv}. Deployments relying on this key may fail at boot.`,
              environments: [prodEnv, ...presentNonProd],
              recommendation: `Promote ${row.key} from ${preferredSource ?? presentNonProd[0] ?? 'non-prod'} or provision a dedicated ${prodEnv} value.`,
              suggestedPromote: preferredSource
                ? { sourceEnv: preferredSource, targetEnv: prodEnv }
                : undefined,
            })
          }
        }
      }
    }

    // 3. Medium (`weak_secret`): weak or placeholder value in prod/staging for sensitive key names
    if (SENSITIVE_KEY_PATTERN.test(row.key) && sensitiveCheckEnvs.length > 0) {
      const weakEnvs: string[] = []
      const reasons = new Set<string>()

      for (const env of sensitiveCheckEnvs) {
        const cell = row.cells[env]
        const val = cell?.exists ? cell.effectiveValue : undefined
        if (val === undefined || val.length === 0) continue
        if (isPublicCertOrKey(val)) continue

        const trimmed = val.trim()
        const isTooShort = val.length < MIN_SENSITIVE_LENGTH
        const isPlaceholder = WEAK_VALUE_PATTERN.test(trimmed)

        if (isTooShort || isPlaceholder) {
          weakEnvs.push(env)
          if (isTooShort) reasons.add(`shorter than ${MIN_SENSITIVE_LENGTH} characters`)
          if (isPlaceholder) reasons.add('matches a dev/test or placeholder prefix')
        }
      }

      if (weakEnvs.length > 0) {
        findings.push({
          id: `${row.key}:weak_secret`,
          severity: 'medium',
          category: 'weak_secret',
          key: row.key,
          title: 'Weak or placeholder secret value',
          description: `Value in ${weakEnvs.join(', ')} is ${[...reasons].join(' and ')}.`,
          environments: weakEnvs,
          recommendation:
            'Replace with a high-entropy generated secret (≥128 bits) using the built-in Secret Generator.',
        })
      }
    }

    // 4. Low (`hygiene`): leading/trailing whitespace or invalid JSON on json-typed keys
    const whitespaceEnvs: string[] = []
    const invalidJsonEnvs: string[] = []

    for (const env of environments) {
      const cell = row.cells[env]
      const val = cell?.exists ? cell.effectiveValue : undefined
      if (val === undefined || val.length === 0) continue

      if (val !== val.trim()) {
        whitespaceEnvs.push(env)
      }

      if (row.valueType === 'json') {
        try {
          JSON.parse(val)
        } catch {
          invalidJsonEnvs.push(env)
        }
      }
    }

    if (whitespaceEnvs.length > 0) {
      findings.push({
        id: `${row.key}:hygiene:whitespace`,
        severity: 'low',
        category: 'hygiene',
        key: row.key,
        title: 'Leading or trailing whitespace detected',
        description: `Extra whitespace around value in ${whitespaceEnvs.join(', ')} can cause subtle authentication or signature mismatches.`,
        environments: whitespaceEnvs,
        recommendation: 'Trim surrounding spaces or newlines and commit the cleaned value.',
      })
    }

    if (invalidJsonEnvs.length > 0) {
      findings.push({
        id: `${row.key}:hygiene:json`,
        severity: 'low',
        category: 'hygiene',
        key: row.key,
        title: 'Invalid JSON payload',
        description: `Key is typed as JSON but fails JSON.parse in ${invalidJsonEnvs.join(', ')}.`,
        environments: invalidJsonEnvs,
        recommendation: 'Validate JSON syntax or update the key value type in Metadata.',
      })
    }
  }

  findings.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    if (sevDiff !== 0) return sevDiff
    return a.key.localeCompare(b.key)
  })

  const counts: HealthCounts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  }
  for (const finding of findings) {
    counts[finding.severity] += 1
  }

  const penalty =
    Math.min(50, counts.critical * 18) +
    Math.min(30, counts.high * 9) +
    Math.min(20, counts.medium * 5) +
    Math.min(10, counts.low * 2)

  const score = Math.max(0, Math.min(100, 100 - penalty))

  return { score, counts, findings }
}

const PROD_VALUE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /localhost|127\.0\.0\.1/, label: 'localhost address' },
  { re: /sk_test_/, label: 'test API key (sk_test_)' },
  { re: /^\s*test/i, label: 'value starting with "test"' },
]

export function analyzeMatrixHealth(
  environments: readonly string[],
  rows: readonly SecretMatrixRow[],
): HealthAnalysis {
  const base = analyzeMatrixHealthInternal(environments, rows)
  const findings = [...base.findings]
  const prodEnvs = environments.filter((env) => isProductionEnv(env))
  const seenValues = new Map<string, string>()

  for (const row of rows) {
    const presentEnvs = environments.filter((env) => row.cells[env]?.exists)
    const values = presentEnvs.map((env) => row.cells[env]?.effectiveValue ?? '')
    const distinct = new Set(values.filter((v) => v !== ''))
    if (distinct.size === 1 && presentEnvs.length >= 2 && values[0] && values[0].length >= 8) {
      for (const env of presentEnvs) {
        const prior = seenValues.get(values[0])
        if (prior && prior !== row.key) {
          findings.push({
            id: `dup:${row.key}:${env}`,
            severity: 'medium',
            category: 'reuse',
            key: row.key,
            title: 'Duplicate value used by another key',
            description: `"${row.key}" has the same value as "${prior}" in ${env}.`,
            environments: [env],
            recommendation: 'Give each key its own generated value.',
          })
          break
        }
      }
      if (values[0]) seenValues.set(values[0], row.key)
    }

    // Same in most envs but different in one
    if (presentEnvs.length >= 3 && distinct.size === 2) {
      const counts = new Map<string, number>()
      for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
      const minority = [...counts.entries()].sort((a, b) => a[1] - b[1])[0]
      if (minority && minority[1] === 1) {
        const oddEnv = presentEnvs[values.indexOf(minority[0])]
        if (oddEnv) {
          findings.push({
            id: `drift:${row.key}`,
            severity: 'low',
            category: 'hygiene',
            key: row.key,
            title: 'Differs in one environment only',
            description: `"${row.key}" is the same in ${presentEnvs.length - 1} environments but different in ${oddEnv}.`,
            environments: [oddEnv],
            recommendation: 'Confirm the difference is intentional, or align the values.',
          })
        }
      }
    }

    for (const env of prodEnvs) {
      const value = row.cells[env]?.effectiveValue
      if (value === undefined) continue
      if (
        /^\s*DEBUG\s*=\s*true/i.test(row.key) ||
        (/debug/i.test(row.key) && value.trim().toLowerCase() === 'true')
      ) {
        findings.push({
          id: `debug-prod:${row.key}`,
          severity: 'high',
          category: 'hygiene',
          key: row.key,
          title: 'Debug enabled in production',
          description: `"${row.key}" is true in ${env}.`,
          environments: [env],
          recommendation: 'Set it to false in production.',
        })
      }
      if (/^http:\/\//i.test(value.trim())) {
        findings.push({
          id: `http-prod:${row.key}:${env}`,
          severity: 'medium',
          category: 'hygiene',
          key: row.key,
          title: 'Unencrypted URL in production',
          description: `"${row.key}" uses http:// in ${env}.`,
          environments: [env],
          recommendation: 'Use https:// for production endpoints.',
        })
      }
      for (const { re, label } of PROD_VALUE_PATTERNS) {
        if (re.test(value)) {
          findings.push({
            id: `devlike:${row.key}:${env}`,
            severity: 'high',
            category: 'hygiene',
            key: row.key,
            title: `Development-looking value in production (${label})`,
            description: `"${row.key}" in ${env} looks like a ${label}.`,
            environments: [env],
            recommendation: 'Replace with the production value.',
          })
          break
        }
      }
    }
  }

  const score = Math.max(
    0,
    Math.min(100, base.score - Math.max(0, findings.length - base.findings.length) * 3),
  )
  const counts: HealthCounts = { critical: 0, high: 0, medium: 0, low: 0 }
  for (const f of findings) {
    if (f.severity === 'critical') counts.critical += 1
    else if (f.severity === 'high') counts.high += 1
    else if (f.severity === 'medium') counts.medium += 1
    else counts.low += 1
  }
  findings.sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.key.localeCompare(b.key),
  )
  return { score, counts, findings }
}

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
