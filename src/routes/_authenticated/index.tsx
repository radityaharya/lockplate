import { useMemo } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useQueries, useQuery } from '@tanstack/react-query'
import {
  Activity,
  ArrowRight,
  Clock,
  Database,
  FileCode2,
  FolderTree,
  KeyRound,
  Layers,
  ShieldCheck,
  Stamp,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useOpenBaoClient, useTokenLease } from '@/features/auth/auth-store'
import { parseCustomMetadata } from '@/lib/openbao/metadata'
import { baoQueries, categorizeMounts } from '@/lib/openbao/queries'
import { envToneClass, formatDuration, sortEnvironmentNames } from '@/lib/utils'

export const Route = createFileRoute('/_authenticated/')({
  component: ControlPlanePage,
})

function ControlPlanePage() {
  const client = useOpenBaoClient()
  const { tokenInfo, renewNow, isRenewing } = useTokenLease({ tick: false })

  const healthQuery = useQuery(baoQueries.health(client))
  const mountsQuery = useQuery(baoQueries.mounts(client))

  const categorized = useMemo(
    () => categorizeMounts(mountsQuery.data?.secret ?? {}),
    [mountsQuery.data],
  )
  const primaryKvMount = categorized.kvV2[0]?.mount ?? 'secret'

  const kvRootQuery = useQuery({
    ...baoQueries.kvList(client, primaryKvMount, ''),
    enabled: categorized.kvV2.length > 0,
  })

  const apps = useMemo(() => {
    return (kvRootQuery.data ?? [])
      .filter((k) => k.endsWith('/'))
      .map((k) => k.slice(0, -1))
      .filter((k) => k !== 'shared')
      .sort((a, b) => a.localeCompare(b))
  }, [kvRootQuery.data])

  const appEnvQueries = useQueries({
    queries: apps.map((app) => baoQueries.kvList(client, primaryKvMount, app)),
  })

  // Also grab metadata for each app's first environment for owner/tags preview
  const appMetaQueries = useQueries({
    queries: apps.map((app, i) => {
      const envs = sortEnvironmentNames(
        (appEnvQueries[i]?.data ?? []).filter((e) => !e.endsWith('/') && Boolean(e)),
      )
      const firstEnv = envs[0] ?? ''
      return {
        ...baoQueries.kvMetadata(client, primaryKvMount, firstEnv ? `${app}/${firstEnv}` : ''),
        enabled: Boolean(firstEnv),
      }
    }),
  })

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-8 p-6 lg:p-8">
        {/* Hero Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-6">
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <Badge variant="default">Control Plane</Badge>
              {healthQuery.data ? (
                <Badge variant={healthQuery.data.sealed ? 'warning' : 'success'}>
                  <Activity className="size-3" />
                  OpenBao v{healthQuery.data.version}
                </Badge>
              ) : null}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg">
              Secrets & Cryptography Overview
            </h1>
            <p className="mt-1 text-xs text-fg-muted">
              Multi-environment KV v2 secret matrices, cryptographic transit keys, dynamic database
              leases, and PKI issuance.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/kv/$mount/browse"
              params={{ mount: primaryKvMount }}
              search={{ path: '' }}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <FolderTree className="size-3.5" />
              KV Browser
            </Link>
            <Link
              to="/access"
              search={{ tab: 'capabilities' }}
              className={buttonVariants({ size: 'sm' })}
            >
              <ShieldCheck className="size-3.5" />
              Capabilities Tester
            </Link>
          </div>
        </div>

        {/* Cluster & Session KPIs */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-fg-muted">
                <span>Cluster Status</span>
                <Activity className="size-4 text-accent" />
              </div>
              <div className="mt-2 text-lg font-semibold text-fg">
                {healthQuery.data?.sealed ? 'Sealed' : 'Healthy & Active'}
              </div>
              <div className="mt-1 font-mono text-[11px] text-fg-subtle">
                {healthQuery.data?.cluster_name || 'openbao-cluster'}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-fg-muted">
                <span>Active Identity</span>
                <ShieldCheck className="size-4 text-accent" />
              </div>
              <div className="mt-2 truncate font-mono text-base font-semibold text-fg">
                {tokenInfo?.display_name || 'token'}
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {(tokenInfo?.policies ?? []).slice(0, 3).map((p) => (
                  <Badge
                    key={p}
                    variant={p === 'root' ? 'danger' : 'secondary'}
                    className="text-[10px]"
                  >
                    {p}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-fg-muted">
                <span>Token Lease TTL</span>
                <Clock className="size-4 text-info" />
              </div>
              <div className="mt-2 font-mono text-lg font-semibold text-fg tabular-nums">
                <DashboardTtlReadout />
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-fg-subtle">
                <span>{tokenInfo?.renewable ? 'Renewable' : 'Fixed TTL'}</span>
                {tokenInfo?.renewable ? (
                  <button
                    type="button"
                    onClick={() => void renewNow()}
                    disabled={isRenewing}
                    className="cursor-pointer font-medium text-accent hover:underline"
                  >
                    {isRenewing ? 'Renewing…' : 'Renew'}
                  </button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-fg-muted">
                <span>Discovered Mounts</span>
                <Layers className="size-4 text-warning" />
              </div>
              <div className="mt-2 text-lg font-semibold text-fg tabular-nums">
                {categorized.kvV2.length +
                  categorized.transit.length +
                  categorized.pki.length +
                  categorized.database.length}{' '}
                Engines
              </div>
              <div className="mt-1 font-mono text-[11px] text-fg-subtle">
                {apps.length} KV apps · {Object.keys(mountsQuery.data?.auth ?? {}).length} auth
                mounts
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Applications Matrix Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-fg">
                Applications ({primaryKvMount}/)
              </h2>
              <p className="text-xs text-fg-muted">
                Open any application to inspect and edit its side-by-side environment matrix.
              </p>
            </div>
          </div>

          {kvRootQuery.isLoading ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Skeleton className="h-36 rounded-xl" />
              <Skeleton className="h-36 rounded-xl" />
            </div>
          ) : apps.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-10 text-center">
                <KeyRound className="mb-2 size-6 text-fg-subtle" />
                <p className="text-sm font-medium">No applications discovered yet</p>
                <p className="mt-1 text-xs text-fg-muted">
                  Run <code className="font-mono">bun run bao:seed</code> or create an app from the
                  sidebar.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {apps.map((app, i) => {
                const envs = sortEnvironmentNames(
                  (appEnvQueries[i]?.data ?? []).filter((k) => !k.endsWith('/') && Boolean(k)),
                )
                const parsedMeta = parseCustomMetadata(appMetaQueries[i]?.data?.custom_metadata)

                return (
                  <Link
                    key={app}
                    to="/apps/$mount/$app"
                    params={{ mount: primaryKvMount, app }}
                    className="group block"
                  >
                    <Card className="h-full transition-all duration-150 group-hover:border-accent/55 group-hover:bg-surface-elevated/80">
                      <CardHeader className="flex-row items-start justify-between space-y-0 border-b-0 pb-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <KeyRound className="size-4 shrink-0 text-accent" />
                            <CardTitle className="truncate font-mono text-sm">{app}</CardTitle>
                          </div>
                          {parsedMeta.app.description ? (
                            <CardDescription className="mt-1 line-clamp-1">
                              {parsedMeta.app.description}
                            </CardDescription>
                          ) : null}
                        </div>
                        <ArrowRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                      </CardHeader>
                      <CardContent className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {envs.map((env) => {
                            const tone = envToneClass(env)
                            return (
                              <span
                                key={env}
                                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${tone.badge}`}
                              >
                                <span className={`size-1.5 rounded-full ${tone.dot}`} />
                                {env}
                              </span>
                            )
                          })}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-subtle">
                          <span>
                            {parsedMeta.app.owner
                              ? `owner: ${parsedMeta.app.owner}`
                              : 'KV v2 matrix'}
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {parsedMeta.app.tags.slice(0, 3).map((tag) => (
                              <Badge key={tag} variant="outline" className="text-[10px]">
                                #{tag}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                )
              })}
            </div>
          )}
        </section>

        {/* Secrets Engines */}
        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-fg">
              Cryptographic & Dynamic Engines
            </h2>
            <p className="text-xs text-fg-muted">
              Mounted engines discovered automatically via{' '}
              <code className="font-mono">/v1/sys/internal/ui/mounts</code>.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {categorized.transit.map((m) => (
              <Link key={m.mount} to="/engines/transit/$mount" params={{ mount: m.mount }}>
                <Card className="h-full transition-all hover:border-env-dev/55 hover:bg-surface-elevated/80">
                  <CardContent className="flex items-start justify-between p-5">
                    <div>
                      <div className="flex items-center gap-2">
                        <FileCode2 className="size-4 text-env-dev" />
                        <span className="text-sm font-semibold">Transit Encryption</span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-fg-muted">{m.mount}/</p>
                      <p className="mt-2 text-xs text-fg-subtle">
                        Encrypt, decrypt, sign, verify, HMAC & rotate cryptographic keys.
                      </p>
                    </div>
                    <ArrowRight className="size-4 text-fg-subtle" />
                  </CardContent>
                </Card>
              </Link>
            ))}

            {categorized.pki.map((m) => (
              <Link key={m.mount} to="/engines/pki/$mount" params={{ mount: m.mount }}>
                <Card className="h-full transition-all hover:border-env-staging/55 hover:bg-surface-elevated/80">
                  <CardContent className="flex items-start justify-between p-5">
                    <div>
                      <div className="flex items-center gap-2">
                        <Stamp className="size-4 text-env-staging" />
                        <span className="text-sm font-semibold">PKI Certificates</span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-fg-muted">{m.mount}/</p>
                      <p className="mt-2 text-xs text-fg-subtle">
                        Issue internal TLS leaf certificates, inspect chains & revoke serials.
                      </p>
                    </div>
                    <ArrowRight className="size-4 text-fg-subtle" />
                  </CardContent>
                </Card>
              </Link>
            ))}

            {categorized.database.map((m) => (
              <Link key={m.mount} to="/engines/database/$mount" params={{ mount: m.mount }}>
                <Card className="h-full transition-all hover:border-accent/55 hover:bg-surface-elevated/80">
                  <CardContent className="flex items-start justify-between p-5">
                    <div>
                      <div className="flex items-center gap-2">
                        <Database className="size-4 text-accent" />
                        <span className="text-sm font-semibold">Dynamic Database Creds</span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-fg-muted">{m.mount}/</p>
                      <p className="mt-2 text-xs text-fg-subtle">
                        Generate ephemeral PostgreSQL credentials with live TTL lease controls.
                      </p>
                    </div>
                    <ArrowRight className="size-4 text-fg-subtle" />
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}

function DashboardTtlReadout() {
  const { remainingSeconds } = useTokenLease({ tick: true })
  return <>{remainingSeconds !== null ? formatDuration(remainingSeconds) : 'Non-expiring'}</>
}
