import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/page'
import { NewApplicationDialog } from '@/components/layout/new-application-dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import { getOpenBaoClient, useOpenBaoClient, useTokenLease } from '@/features/auth/auth-store'
import {
  EnginesSection,
  RecentChangesSection,
  type ActivityItem,
} from '@/features/dashboard/activity-engines-section'
import {
  AppsOverviewSection,
  buildAppSummary,
  SharedBundlesSection,
} from '@/features/dashboard/apps-overview-section'
import { HomePending, ServerSummarySection } from '@/features/dashboard/dashboard-kpis'
import { baoQueries, categorizeMounts } from '@/lib/openbao/queries'
import { cn, normalizeMountPath, sortEnvironmentNames } from '@/lib/utils'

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

function HomePage() {
  const client = useOpenBaoClient()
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

  const summaries = apps.map((app, i) =>
    buildAppSummary({
      app,
      envNamesQuery: appEnvQueries[i],
      byPath,
      secretQueries: envSecretQueries,
      metaQueries: envMetaQueries,
    }),
  )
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

  const appsPending =
    mountsQuery.isPending || (categorized.kvV2.length > 0 && kvRootQuery.isPending)
  const loadError = mountsQuery.isError
    ? mountsQuery.error
    : kvRootQuery.isError
      ? kvRootQuery.error
      : null

  function openNewApp() {
    setNewAppOpen(true)
  }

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

      <AppsOverviewSection
        appsPending={appsPending}
        summaries={summaries}
        visibleSummaries={visibleSummaries}
        allEnvs={allEnvs}
        filter={filter}
        onFilterChange={setFilter}
        primaryKvMount={primaryKvMount}
        onNewApp={openNewApp}
      />

      <SharedBundlesSection
        sharedBundles={sharedBundles}
        primaryKvMount={primaryKvMount}
        onNewShared={() => setNewSharedOpen(true)}
      />

      <RecentChangesSection
        recentChanges={recentChanges}
        changesPending={changesPending}
        primaryKvMount={primaryKvMount}
      />

      <EnginesSection
        categorized={categorized}
        transitKeyQueries={transitKeyQueries}
        pkiRoleQueries={pkiRoleQueries}
        pkiCertQueries={pkiCertQueries}
        dbRoleQueries={dbRoleQueries}
        enginesPending={mountsQuery.isPending}
      />

      <ServerSummarySection
        healthQuery={healthQuery}
        tokenInfo={tokenInfo}
        tokenIsLoading={tokenIsLoading}
      />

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
