import { useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQueries, useQuery } from '@tanstack/react-query'
import { ChevronRight, Plus, Search } from 'lucide-react'
import {
  Dot,
  EmptyState,
  EnvLabel,
  envDotClass,
  Page,
  PageHeader,
  PropertyList,
  Section,
  Table,
  TableShell,
  Td,
  Th,
  THead,
  Tr,
} from '@/components/layout/page'
import { NewApplicationDialog } from '@/components/layout/new-application-dialog'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { getOpenBaoClient, useOpenBaoClient, useTokenLease } from '@/features/auth/auth-store'
import { parseCustomMetadata } from '@/lib/openbao/metadata'
import { baoQueries, categorizeMounts } from '@/lib/openbao/queries'
import { cn, formatRelativeTime, normalizeMountPath, sortEnvironmentNames } from '@/lib/utils'

export const Route = createFileRoute('/_authenticated/')({
  loader: async ({ context }) => {
    const client = getOpenBaoClient(context.queryClient)
    try {
      const mounts = await context.queryClient.ensureQueryData(baoQueries.mounts(client))
      void context.queryClient.prefetchQuery(baoQueries.health(client))
      void context.queryClient.prefetchQuery(baoQueries.self(client))
      const primaryKvMount = categorizeMounts(mounts?.secret ?? {}).kvV2[0]?.mount ?? 'secret'
      await context.queryClient.ensureQueryData(baoQueries.kvList(client, primaryKvMount, ''))
    } catch {
      // The page renders its own error states; a failed prefetch must not
      // replace the whole screen with the root error page.
    }
  },
  pendingComponent: HomePending,
  component: HomePage,
})

function HomePending() {
  return (
    <Page>
      <div className="flex items-start justify-between gap-6">
        <Skeleton className="h-7 w-24" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-40" />
        </div>
      </div>

      <Section title={<Skeleton className="h-5 w-32" />} className="mt-8">
        <TableShell>
          <Table>
            <THead>
              <Tr>
                <Th>Name</Th>
                {[0, 1, 2].map((i) => (
                  <Th key={i} className="hidden sm:table-cell">
                    <Skeleton className="h-3 w-16" />
                  </Th>
                ))}
                <Th className="hidden md:table-cell">Updated</Th>
                <Th className="w-10" />
              </Tr>
            </THead>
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
      </Section>

      <Section title={<Skeleton className="h-5 w-36" />} className="mt-8">
        <TableShell aria-hidden>
          <Table>
            <tbody>
              {[0, 1, 2, 3].map((i) => (
                <Tr key={i}>
                  <Td className="hidden sm:table-cell">
                    <Skeleton className="h-4 w-12" />
                  </Td>
                  <Td>
                    <span className="flex items-center gap-3">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="hidden h-4 w-20 sm:block" />
                    </span>
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-20" />
                  </Td>

                  <Td />
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      </Section>

      <Section title={<Skeleton className="h-5 w-20" />} className="mt-8">
        <TableShell aria-hidden>
          <Table>
            <tbody>
              {[0, 1, 2].map((i) => (
                <Tr key={i}>
                  <Td>
                    <Skeleton className="h-4 w-20" />
                  </Td>
                  <Td className="hidden sm:table-cell">
                    <Skeleton className="h-4 w-16" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-32" />
                  </Td>
                  <Td />
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      </Section>

      <Section title={<Skeleton className="h-5 w-16" />} className="mt-8">
        <div className="grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      </Section>
    </Page>
  )
}

interface ActivityItem {
  id: string
  app: string
  env: string
  version: number
  timestamp: string
  timestampMs: number
  kind: 'written' | 'deleted' | 'destroyed'
}

function HomePage() {
  const client = useOpenBaoClient()
  const navigate = useNavigate()
  const { tokenInfo, isLoading: tokenIsLoading } = useTokenLease({ tick: false })

  const [filter, setFilter] = useState('')
  const [newAppOpen, setNewAppOpen] = useState(false)
  const [newSharedOpen, setNewSharedOpen] = useState(false)

  const healthQuery = useQuery(baoQueries.health(client))
  const mountsQuery = useQuery(baoQueries.mounts(client))

  const categorized = categorizeMounts(mountsQuery.data?.secret ?? {})
  const primaryKvMount = categorized.kvV2[0]?.mount ?? 'secret'

  const kvRootQuery = useQuery({
    ...baoQueries.kvList(client, primaryKvMount, ''),
    enabled: categorized.kvV2.length > 0,
  })

  const kvSharedQuery = useQuery({
    ...baoQueries.kvList(client, primaryKvMount, 'shared'),
    enabled: categorized.kvV2.length > 0,
  })

  const sharedBundles =
    mountsQuery.isPending || kvSharedQuery.isPending
      ? []
      : (kvSharedQuery.data ?? [])
          .filter((k) => k.endsWith('/'))
          .map((k) => k.slice(0, -1))
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b))

  const apps =
    mountsQuery.isPending || kvRootQuery.isPending
      ? []
      : (kvRootQuery.data ?? [])
          .filter((k) => k.endsWith('/'))
          .map((k) => k.slice(0, -1))
          .filter((k) => k !== 'shared')
          .sort((a, b) => a.localeCompare(b))

  const appEnvQueries = useQueries({
    queries: apps.map((app) => baoQueries.kvList(client, primaryKvMount, app)),
  })

  const targets = apps.flatMap((app, i) => {
    const envs = sortEnvironmentNames(
      (appEnvQueries[i]?.data ?? []).filter((e) => !e.endsWith('/') && Boolean(e)),
    )
    return envs.map((env) => ({ app, env, path: `${app}/${env}` }))
  })

  const envSecretQueries = useQueries({
    queries: targets.map((t) => ({
      ...baoQueries.kvSecret(client, primaryKvMount, t.path),
      retry: false,
    })),
  })
  const envMetaQueries = useQueries({
    queries: targets.map((t) => ({
      ...baoQueries.kvMetadata(client, primaryKvMount, t.path),
      retry: false,
    })),
  })

  const byPath = new Map<string, number>()
  targets.forEach((t, i) => byPath.set(t.path, i))

  function summaryFor(app: string, appIndex: number) {
    const envQuery = appEnvQueries[appIndex]
    const envNames = sortEnvironmentNames(
      (envQuery?.data ?? []).filter((e) => !e.endsWith('/') && Boolean(e)),
    )
    let pending = Boolean(envQuery?.isPending)
    let readable = 0
    let lastUpdated: string | null = null
    let lastMs = -1
    let owner = ''
    let description = ''
    const keyPresence = new Map<string, number>()
    const envKeyCounts: Array<{ env: string; count: number | null }> = []

    for (const env of envNames) {
      const idx = byPath.get(`${app}/${env}`)
      const secretQ = idx !== undefined ? envSecretQueries[idx] : undefined
      const metaQ = idx !== undefined ? envMetaQueries[idx] : undefined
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
      envsPending: Boolean(envQuery?.isPending),
      pending,
      readable,
      keyCount: keyPresence.size,
      drift,
      lastUpdated,
      owner,
      description,
    }
  }

  const summaries = apps.map((app, i) => summaryFor(app, i))
  const allEnvs = sortEnvironmentNames([...new Set(summaries.flatMap((s) => s.envNames))])
  const needle = filter.trim().toLowerCase()
  const visibleSummaries = needle
    ? summaries.filter(
        (s) =>
          s.app.toLowerCase().includes(needle) ||
          s.description.toLowerCase().includes(needle) ||
          s.owner.toLowerCase().includes(needle) ||
          s.envNames.some((e) => e.toLowerCase().includes(needle)),
      )
    : summaries

  const activities: ActivityItem[] = []
  targets.forEach((t, i) => {
    const meta = envMetaQueries[i]?.data
    const versions = meta?.versions ?? {}
    if (Object.keys(versions).length > 0) {
      for (const [verKey, info] of Object.entries(versions)) {
        const version = Number(verKey)
        const ms = info.created_time ? Date.parse(info.created_time) : NaN
        if (!info.created_time || !Number.isFinite(version) || Number.isNaN(ms)) continue
        activities.push({
          id: `${t.path}:v${version}`,
          app: t.app,
          env: t.env,
          version,
          timestamp: info.created_time,
          timestampMs: ms,
          kind: info.destroyed ? 'destroyed' : info.deletion_time ? 'deleted' : 'written',
        })
      }
      return
    }
    const secretMeta = envSecretQueries[i]?.data?.metadata
    if (secretMeta?.created_time) {
      const ms = Date.parse(secretMeta.created_time)
      if (!Number.isNaN(ms)) {
        activities.push({
          id: `${t.path}:v${secretMeta.version}`,
          app: t.app,
          env: t.env,
          version: secretMeta.version,
          timestamp: secretMeta.created_time,
          timestampMs: ms,
          kind: secretMeta.destroyed
            ? 'destroyed'
            : secretMeta.deletion_time
              ? 'deleted'
              : 'written',
        })
      }
    }
  })
  activities.sort((a, b) => b.timestampMs - a.timestampMs || b.version - a.version)
  const recentChanges = activities.slice(0, 8)
  const changesPending =
    targets.length > 0 &&
    (envSecretQueries.some((q) => q.isPending) || envMetaQueries.some((q) => q.isPending))

  const transitKeyQueries = useQueries({
    queries: categorized.transit.map((m) => ({
      ...baoQueries.transitKeys(client, m.mount),
      retry: false,
    })),
  })
  const pkiRoleQueries = useQueries({
    queries: categorized.pki.map((m) => ({
      ...baoQueries.pkiRoles(client, m.mount),
      retry: false,
    })),
  })
  const pkiCertQueries = useQueries({
    queries: categorized.pki.map((m) => ({
      ...baoQueries.pkiCerts(client, m.mount),
      retry: false,
    })),
  })
  const dbRoleQueries = useQueries({
    queries: categorized.database.map((m) => ({
      ...baoQueries.dbRoles(client, m.mount),
      retry: false,
    })),
  })

  const enginesPending = mountsQuery.isPending
  const hasEngines =
    categorized.transit.length + categorized.pki.length + categorized.database.length > 0

  function openNewApp() {
    setNewAppOpen(true)
  }

  const appsPending =
    mountsQuery.isPending || (categorized.kvV2.length > 0 && kvRootQuery.isPending)
  const loadError = mountsQuery.isError
    ? mountsQuery.error
    : kvRootQuery.isError
      ? kvRootQuery.error
      : null

  return (
    <Page>
      <PageHeader
        className="flex-row items-center justify-between gap-3"
        title="Home"
        actions={
          <>
            <Link
              to="/kv/$mount/browse"
              params={{ mount: primaryKvMount }}
              search={{ path: '' }}
              className={cn(buttonVariants({ variant: 'pill' }), 'hidden sm:inline-flex')}
            >
              Browse KV
            </Link>
            <Button onClick={openNewApp}>
              <Plus />
              New application
            </Button>
          </>
        }
      />

      {loadError ? (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <p className="text-sm text-danger">
            Couldn’t load applications. {loadError instanceof Error ? loadError.message : ''}
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              void mountsQuery.refetch()
              void kvRootQuery.refetch()
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}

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
                onChange={(e) => setFilter(e.target.value)}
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
              <Button size="sm" onClick={openNewApp}>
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

      {sharedBundles.length > 0 ? (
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
            <Button variant="ghost" size="sm" onClick={() => setNewSharedOpen(true)}>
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
      ) : null}

      <Section title="Recent changes" className="mt-8">
        {changesPending && recentChanges.length === 0 ? (
          <TableShell aria-hidden>
            <Table>
              <tbody>
                {[0, 1, 2, 3].map((i) => (
                  <Tr key={i}>
                    <Td className="hidden sm:table-cell">
                      <Skeleton className="h-4 w-12" />
                    </Td>
                    <Td>
                      <span className="flex items-center gap-3">
                        <Skeleton className="h-4 w-40" />
                        <Skeleton className="hidden h-4 w-20 sm:block" />
                      </span>
                    </Td>
                    <Td>
                      <Skeleton className="h-4 w-20" />
                    </Td>
                    <Td />
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
        ) : recentChanges.length === 0 ? (
          <p className="text-sm text-fg-muted">No changes yet.</p>
        ) : (
          <TableShell>
            <Table className="[table-layout:auto] sm:[table-layout:fixed]">
              <THead className="hidden sm:table-header-group">
                <Tr>
                  <Th className="hidden w-24 sm:table-cell">When</Th>
                  <Th>Application</Th>
                  <Th className="w-28 sm:w-35">Change</Th>
                  <Th className="w-10" aria-label="" />
                </Tr>
              </THead>
              <tbody>
                {recentChanges.map((item) => (
                  <Tr
                    key={item.id}
                    interactive
                    className="h-auto sm:h-10"
                    title={new Date(item.timestamp).toLocaleString()}
                    onClick={() =>
                      void navigate({
                        to: '/apps/$mount/$app',
                        params: { mount: primaryKvMount, app: item.app },
                      })
                    }
                  >
                    <Td className="hidden py-3 whitespace-nowrap text-sm text-fg-muted tabular-nums sm:table-cell sm:py-0">
                      {formatRelativeTime(item.timestamp)}
                    </Td>
                    <Td className="max-w-80 py-3 sm:py-0">
                      <span className="flex min-w-0 items-center gap-3">
                        <Link
                          to="/apps/$mount/$app"
                          params={{ mount: primaryKvMount, app: item.app }}
                          onClick={(e) => e.stopPropagation()}
                          className="min-w-0 truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          {item.app}
                        </Link>
                        <EnvLabel env={item.env} className="hidden shrink-0 sm:inline-flex" />
                      </span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-fg-subtle sm:hidden">
                        <span className="whitespace-nowrap tabular-nums">
                          {formatRelativeTime(item.timestamp)}
                        </span>
                        <EnvLabel env={item.env} className="text-xs whitespace-nowrap" />
                      </span>
                    </Td>
                    <Td className="py-3 whitespace-nowrap text-sm text-fg-muted sm:py-0">
                      <span className="font-mono tabular-nums">v{item.version}</span> {item.kind}
                    </Td>
                    <Td className="py-3 text-right sm:py-0">
                      <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
        )}
      </Section>

      <Section title="Engines" className="mt-8">
        {enginesPending ? (
          <TableShell aria-hidden>
            <Table>
              <tbody>
                {[0, 1, 2].map((i) => (
                  <Tr key={i}>
                    <Td>
                      <Skeleton className="h-4 w-20" />
                    </Td>
                    <Td className="hidden sm:table-cell">
                      <Skeleton className="h-4 w-16" />
                    </Td>
                    <Td>
                      <Skeleton className="h-4 w-32" />
                    </Td>

                    <Td />
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
        ) : !hasEngines ? (
          <p className="text-sm text-fg-muted">No engines mounted.</p>
        ) : (
          <TableShell>
            <Table className="[table-layout:fixed]">
              <THead>
                <Tr>
                  <Th className="w-32 sm:w-44">Engine</Th>
                  <Th className="hidden w-28 sm:table-cell">Type</Th>
                  <Th>Contents</Th>
                  <Th className="w-10" aria-label="" />
                </Tr>
              </THead>
              <tbody>
                {categorized.transit.map((m, i) => {
                  const q = transitKeyQueries[i]
                  return (
                    <Tr
                      key={`transit-${m.mount}`}
                      interactive
                      onClick={() =>
                        void navigate({
                          to: '/engines/transit/$mount',
                          params: { mount: m.mount },
                        })
                      }
                    >
                      <Td className="max-w-40">
                        <Link
                          to="/engines/transit/$mount"
                          params={{ mount: m.mount }}
                          onClick={(e) => e.stopPropagation()}
                          className="block truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          {m.mount}/
                        </Link>
                      </Td>
                      <Td className="hidden text-sm text-fg sm:table-cell">Transit</Td>
                      <Td>
                        {q?.isPending ? (
                          <Skeleton className="h-4 w-16" />
                        ) : q?.isError ? (
                          <span className="text-fg-subtle">—</span>
                        ) : (
                          <span className="text-sm whitespace-normal text-fg-muted tabular-nums sm:whitespace-nowrap">
                            {(q?.data ?? []).length} keys
                          </span>
                        )}
                      </Td>

                      <Td className="text-right">
                        <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                      </Td>
                    </Tr>
                  )
                })}
                {categorized.pki.map((m, i) => {
                  const rolesQ = pkiRoleQueries[i]
                  const certsQ = pkiCertQueries[i]
                  const pending = Boolean(rolesQ?.isPending || certsQ?.isPending)
                  const parts: string[] = []
                  if (rolesQ && !rolesQ.isError && rolesQ.data) {
                    parts.push(
                      `${rolesQ.data.length} ${rolesQ.data.length === 1 ? 'role' : 'roles'}`,
                    )
                  }
                  if (certsQ && !certsQ.isError && certsQ.data) {
                    parts.push(
                      `${certsQ.data.length} ${certsQ.data.length === 1 ? 'certificate' : 'certificates'}`,
                    )
                  }
                  return (
                    <Tr
                      key={`pki-${m.mount}`}
                      interactive
                      onClick={() =>
                        void navigate({
                          to: '/engines/pki/$mount',
                          params: { mount: m.mount },
                        })
                      }
                    >
                      <Td className="max-w-40">
                        <Link
                          to="/engines/pki/$mount"
                          params={{ mount: m.mount }}
                          onClick={(e) => e.stopPropagation()}
                          className="block truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          {m.mount}/
                        </Link>
                      </Td>
                      <Td className="hidden text-sm text-fg sm:table-cell">PKI</Td>
                      <Td>
                        {pending ? (
                          <Skeleton className="h-4 w-32" />
                        ) : parts.length === 0 ? (
                          <span className="text-fg-subtle">—</span>
                        ) : (
                          <span className="text-sm whitespace-normal text-fg-muted tabular-nums sm:whitespace-nowrap">
                            {parts.join(' · ')}
                          </span>
                        )}
                      </Td>

                      <Td className="text-right">
                        <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                      </Td>
                    </Tr>
                  )
                })}
                {categorized.database.map((m, i) => {
                  const q = dbRoleQueries[i]
                  return (
                    <Tr
                      key={`database-${m.mount}`}
                      interactive
                      onClick={() =>
                        void navigate({
                          to: '/engines/database/$mount',
                          params: { mount: m.mount },
                        })
                      }
                    >
                      <Td className="max-w-40">
                        <Link
                          to="/engines/database/$mount"
                          params={{ mount: m.mount }}
                          onClick={(e) => e.stopPropagation()}
                          className="block truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          {m.mount}/
                        </Link>
                      </Td>
                      <Td className="hidden text-sm text-fg sm:table-cell">Database</Td>
                      <Td>
                        {q?.isPending ? (
                          <Skeleton className="h-4 w-16" />
                        ) : q?.isError ? (
                          <span className="text-fg-subtle">—</span>
                        ) : (
                          <span className="text-sm whitespace-normal text-fg-muted tabular-nums sm:whitespace-nowrap">
                            {(q?.data ?? []).length} roles
                          </span>
                        )}
                      </Td>

                      <Td className="text-right">
                        <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                      </Td>
                    </Tr>
                  )
                })}
              </tbody>
            </Table>
          </TableShell>
        )}
      </Section>

      <Section title="Server" className="mt-8">
        <PropertyList
          columns={3}
          items={[
            {
              label: 'Version',
              mono: true,
              value: healthQuery.isPending ? (
                <Skeleton className="h-4 w-16" />
              ) : healthQuery.data ? (
                `v${healthQuery.data.version}`
              ) : (
                '—'
              ),
            },
            {
              label: 'Cluster',
              mono: true,
              value: healthQuery.isPending ? (
                <Skeleton className="h-4 w-32" />
              ) : healthQuery.data?.cluster_name ? (
                healthQuery.data.cluster_name
              ) : (
                '—'
              ),
            },
            {
              label: 'Status',
              value: healthQuery.isPending ? (
                <Skeleton className="h-4 w-20" />
              ) : healthQuery.data ? (
                <span className="inline-flex items-center gap-1.5">
                  <Dot className={healthQuery.data.sealed ? 'bg-warning' : 'bg-success'} />
                  {healthQuery.data.sealed ? 'Sealed' : 'Unsealed'}
                </span>
              ) : (
                '—'
              ),
            },
            {
              label: 'Signed in as',
              value:
                tokenIsLoading && !tokenInfo ? (
                  <Skeleton className="h-4 w-28" />
                ) : tokenInfo ? (
                  <span className="truncate">
                    {tokenInfo.display_name || 'token'}
                    {tokenInfo.policies.includes('root') ? (
                      <span className="text-fg-subtle"> (root)</span>
                    ) : tokenInfo.policies.length > 0 ? (
                      <span className="text-fg-subtle"> ({tokenInfo.policies.join(', ')})</span>
                    ) : null}
                  </span>
                ) : (
                  '—'
                ),
            },
          ]}
        />
        {healthQuery.isError ? (
          <p className="text-sm text-danger">Couldn’t load server status.</p>
        ) : null}
      </Section>

      <NewApplicationDialog
        open={newAppOpen}
        onOpenChange={setNewAppOpen}
        mounts={categorized.kvV2.map((m) => normalizeMountPath(m.mount))}
        defaultMount={normalizeMountPath(primaryKvMount)}
        existingApps={(m) => (m === normalizeMountPath(primaryKvMount) ? apps : [])}
      />

      <NewApplicationDialog
        open={newSharedOpen}
        onOpenChange={setNewSharedOpen}
        kind="shared"
        mounts={categorized.kvV2.map((m) => normalizeMountPath(m.mount))}
        defaultMount={normalizeMountPath(primaryKvMount)}
        existingApps={(m) => (m === normalizeMountPath(primaryKvMount) ? sharedBundles : [])}
      />
    </Page>
  )
}
