import type { UseQueryResult } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronRight, Plus, Search } from 'lucide-react'
import {
  Dot,
  EmptyState,
  envDotClass,
  Section,
  Table,
  TableShell,
  Td,
  Th,
  THead,
  Tr,
} from '@/components/layout/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { parseCustomMetadata } from '@/lib/openbao/metadata'
import type { KvMetadata, KvReadSecret } from '@/lib/openbao/schemas'
import { cn, formatRelativeTime, sortEnvironmentNames } from '@/lib/utils'

export interface EnvKeyCount {
  env: string
  count: number | null
}

export interface AppSummary {
  app: string
  envNames: string[]
  envKeyCounts: EnvKeyCount[]
  envsPending: boolean
  pending: boolean
  readable: number
  keyCount: number
  drift: number
  lastUpdated: string | null
  owner: string
  description: string
}

interface BuildAppSummaryArgs {
  app: string
  envNamesQuery: UseQueryResult<string[], Error> | undefined
  byPath: ReadonlyMap<string, number>
  secretQueries: readonly UseQueryResult<KvReadSecret, Error>[]
  metaQueries: readonly UseQueryResult<KvMetadata | null, Error>[]
}

export function buildAppSummary({
  app,
  envNamesQuery,
  byPath,
  secretQueries,
  metaQueries,
}: BuildAppSummaryArgs): AppSummary {
  const envNames = sortEnvironmentNames(
    (envNamesQuery?.data ?? []).filter((e) => !e.endsWith('/') && Boolean(e)),
  )
  let pending = Boolean(envNamesQuery?.isPending)
  let readable = 0
  let lastUpdated: string | null = null
  let lastMs = -1
  let owner = ''
  let description = ''
  const keyPresence = new Map<string, number>()
  const envKeyCounts: EnvKeyCount[] = []

  for (const env of envNames) {
    const idx = byPath.get(`${app}/${env}`)
    const secretQ = idx !== undefined ? secretQueries[idx] : undefined
    const metaQ = idx !== undefined ? metaQueries[idx] : undefined
    if (secretQ?.isPending || metaQ?.isPending) pending = true

    const data = secretQ?.data?.data
    if (data && !secretQ?.isError) {
      readable += 1
      let envCount = 0
      for (const [key, val] of Object.entries(data)) {
        if (val === null || val === undefined) continue
        envCount += 1
        keyPresence.set(key, (keyPresence.get(key) ?? 0) + 1)
      }
      envKeyCounts.push({ env, count: envCount })
    } else {
      envKeyCounts.push({ env, count: null })
    }

    const updated = metaQ?.data?.updated_time ?? secretQ?.data?.metadata?.created_time ?? null
    if (updated) {
      const ms = Date.parse(updated)
      if (!Number.isNaN(ms) && ms > lastMs) {
        lastMs = ms
        lastUpdated = updated
      }
    }

    const parsed = parseCustomMetadata(
      metaQ?.data?.custom_metadata ?? secretQ?.data?.metadata?.custom_metadata,
    )
    if (!owner) owner = parsed.app.owner
    if (!description) description = parsed.app.description
  }

  let drift = 0
  if (!pending && readable >= 2) {
    for (const count of keyPresence.values()) {
      if (count < readable) drift += 1
    }
  }

  return {
    app,
    envNames,
    envKeyCounts,
    envsPending: Boolean(envNamesQuery?.isPending),
    pending,
    readable,
    keyCount: keyPresence.size,
    drift,
    lastUpdated,
    owner,
    description,
  }
}

interface AppsOverviewSectionProps {
  appsPending: boolean
  summaries: AppSummary[]
  visibleSummaries: AppSummary[]
  allEnvs: string[]
  filter: string
  onFilterChange: (value: string) => void
  primaryKvMount: string
  onNewApp: () => void
}

export function AppsOverviewSection({
  appsPending,
  summaries,
  visibleSummaries,
  allEnvs,
  filter,
  onFilterChange,
  primaryKvMount,
  onNewApp,
}: AppsOverviewSectionProps) {
  const navigate = useNavigate()

  return (
    <Section
      className="mt-8"
      title={
        <span className="flex items-baseline gap-2">
          Applications
          {appsPending ? (
            <Skeleton className="inline-block h-3.5 w-5" />
          ) : (
            <span className="text-sm font-normal text-fg-subtle tabular-nums">
              ({summaries.length})
            </span>
          )}
        </span>
      }
      actions={
        appsPending || summaries.length >= 8 ? (
          <div className="relative w-44 sm:w-52">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={filter}
              onChange={(e) => onFilterChange(e.target.value)}
              placeholder="Filter applications"
              aria-label="Filter applications"
              className="pl-8"
            />
          </div>
        ) : undefined
      }
    >
      {appsPending ? (
        <TableShell>
          <Table>
            <tbody aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <Tr key={i}>
                  <Td>
                    <Skeleton className="h-4 w-28" />
                  </Td>
                  {[0, 1, 2].map((j) => (
                    <Td key={j} className="hidden sm:table-cell">
                      <Skeleton className="h-4 w-6" />
                    </Td>
                  ))}
                  <Td className="hidden md:table-cell">
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td />
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      ) : summaries.length === 0 ? (
        <EmptyState
          title="No applications yet"
          description="Create an application to start storing secrets by environment."
          action={
            <Button size="sm" onClick={onNewApp}>
              <Plus />
              New application
            </Button>
          }
        />
      ) : (
        <TableShell>
          <Table>
            <THead>
              <Tr>
                <Th>Name</Th>
                {allEnvs.map((env) => (
                  <Th key={env} className="hidden sm:table-cell">
                    <span className="inline-flex items-center gap-1.5">
                      <Dot className={envDotClass(env)} />
                      {env}
                    </span>
                  </Th>
                ))}
                <Th className="hidden md:table-cell">Updated</Th>
                <Th className="w-10" aria-label="" />
              </Tr>
            </THead>
            <tbody>
              {visibleSummaries.length === 0 ? (
                <Tr>
                  <Td
                    colSpan={allEnvs.length + 3}
                    className="py-8 text-center text-sm text-fg-muted"
                  >
                    No applications match “{filter.trim()}”.
                  </Td>
                </Tr>
              ) : (
                visibleSummaries.map((s) => (
                  <Tr
                    key={s.app}
                    interactive
                    className={cn('h-auto sm:h-10', s.description && 'sm:h-12')}
                    onClick={() =>
                      void navigate({
                        to: '/apps/$mount/$app',
                        params: { mount: primaryKvMount, app: s.app },
                      })
                    }
                  >
                    <Td className="max-w-72 py-3 sm:py-0">
                      <span className="flex min-w-0 items-center gap-2">
                        <Link
                          to="/apps/$mount/$app"
                          params={{ mount: primaryKvMount, app: s.app }}
                          onClick={(e) => e.stopPropagation()}
                          className="min-w-0 truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          {s.app}
                        </Link>
                        {!s.pending && s.drift > 0 ? (
                          <Badge
                            variant="warning"
                            title="Keys missing in some environments"
                            className="shrink-0"
                          >
                            {s.drift} drift
                          </Badge>
                        ) : null}
                      </span>
                      {s.description ? (
                        <p className="truncate text-xs text-fg-muted">{s.description}</p>
                      ) : null}
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs whitespace-nowrap text-fg-muted tabular-nums sm:hidden">
                        {s.envsPending ? (
                          <Skeleton className="h-3.5 w-32" />
                        ) : (
                          <>
                            {s.envNames.length} env{s.envNames.length === 1 ? '' : 's'}
                            <span aria-hidden className="text-fg-subtle">
                              ·
                            </span>
                            {s.readable === 0 ? '—' : s.keyCount} key
                            {s.keyCount === 1 ? '' : 's'}
                          </>
                        )}
                      </span>
                    </Td>
                    {allEnvs.map((env) => {
                      const entry = s.envKeyCounts.find((e) => e.env === env)
                      return (
                        <Td key={env} className="hidden sm:table-cell">
                          {s.envsPending ? (
                            <Skeleton className="h-4 w-6" />
                          ) : (
                            <span
                              className="font-mono text-sm tabular-nums"
                              title={`${env}: ${entry?.count ?? '—'} keys`}
                            >
                              {entry?.count ?? <span className="text-fg-subtle">—</span>}
                            </span>
                          )}
                        </Td>
                      )
                    })}
                    <Td className="hidden md:table-cell">
                      {s.pending ? (
                        <Skeleton className="h-4 w-14" />
                      ) : s.lastUpdated ? (
                        <span className="text-sm text-fg-muted">
                          {formatRelativeTime(s.lastUpdated)}
                        </span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </Td>
                    <Td className="text-right">
                      <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                    </Td>
                  </Tr>
                ))
              )}
            </tbody>
          </Table>
        </TableShell>
      )}
    </Section>
  )
}

interface SharedBundlesSectionProps {
  sharedBundles: string[]
  primaryKvMount: string
  onNewShared: () => void
}

export function SharedBundlesSection({
  sharedBundles,
  primaryKvMount,
  onNewShared,
}: SharedBundlesSectionProps) {
  const navigate = useNavigate()

  if (sharedBundles.length === 0) return null

  return (
    <Section
      title={
        <span className="inline-flex items-baseline gap-2">
          Shared bundles
          <span className="font-mono text-xs font-normal text-fg-subtle tabular-nums">
            {sharedBundles.length}
          </span>
        </span>
      }
      actions={
        <Button variant="ghost" size="sm" onClick={onNewShared}>
          <Plus /> New shared bundle
        </Button>
      }
      className="mt-8"
    >
      <TableShell>
        <Table>
          <THead>
            <Tr>
              <Th>Bundle</Th>
              <Th>Path</Th>
              <Th className="w-10" aria-label="" />
            </Tr>
          </THead>
          <tbody>
            {sharedBundles.map((bundle) => (
              <Tr
                key={bundle}
                interactive
                onClick={() =>
                  void navigate({
                    to: '/shared/$mount/$bundle',
                    params: { mount: primaryKvMount, bundle },
                  })
                }
              >
                <Td>
                  <Link
                    to="/shared/$mount/$bundle"
                    params={{ mount: primaryKvMount, bundle }}
                    onClick={(e) => e.stopPropagation()}
                    className="font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    {bundle}
                  </Link>
                </Td>
                <Td className="font-mono text-xs text-fg-subtle">
                  {primaryKvMount}/shared/{bundle}/
                </Td>
                <Td className="text-right">
                  <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </TableShell>
    </Section>
  )
}
