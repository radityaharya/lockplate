import { createFileRoute } from '@tanstack/react-router'
import { PageWide, TableShell } from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import { getOpenBaoClient } from '@/features/auth/auth-store'
import { KvMatrixWorkspace } from '@/features/kv-matrix'
import { buildEnvSubPath } from '@/features/kv-matrix/matrix-builder'
import { baoQueries } from '@/lib/openbao/queries'
import { matrixSearchSchema } from '@/lib/router-search'
import { sortEnvironmentNames } from '@/lib/utils'

export const Route = createFileRoute('/_authenticated/apps/$mount/$app')({
  validateSearch: matrixSearchSchema,
  loader: async ({ context, params }) => {
    const client = getOpenBaoClient(context.queryClient)
    const envs = await context.queryClient.ensureQueryData(
      baoQueries.kvList(client, params.mount, params.app),
    )
    const environments = sortEnvironmentNames(
      envs.map((e) => e.replace(/\/+$/, '')).filter(Boolean),
    )
    await Promise.all(
      environments.flatMap((env) => {
        const subPath = buildEnvSubPath(params.app, env)
        return [
          context.queryClient
            .ensureQueryData(baoQueries.kvSecret(client, params.mount, subPath))
            .catch(() => undefined),
          context.queryClient
            .ensureQueryData(baoQueries.kvMetadata(client, params.mount, subPath))
            .catch(() => undefined),
        ]
      }),
    )
    return { environments }
  },
  pendingComponent: AppPagePending,
  component: AppMatrixPage,
})

function AppPagePending() {
  return (
    <PageWide>
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="mt-5 flex gap-4 border-b border-hairline pb-2.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-4 w-16" />
        ))}
      </div>
      <div className="mt-6 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-24" />
          <Skeleton className="ml-auto h-8 w-32" />
        </div>
        <TableShell>
          <div className="flex h-10 items-center gap-3 border-b border-hairline-strong bg-surface-elevated px-3">
            <Skeleton className="h-3 w-8" />
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-32 flex-1" />
            <Skeleton className="h-3 w-32 flex-1" />
            <Skeleton className="h-3 w-32 flex-1" />
          </div>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex h-10 items-center gap-3 border-b border-hairline px-3">
              <Skeleton className="h-3 w-8" />
              <Skeleton className="h-3 w-44" />
              <Skeleton className="h-3 w-full flex-1" />
              <Skeleton className="h-3 w-full flex-1" />
              <Skeleton className="h-3 w-full flex-1" />
            </div>
          ))}
        </TableShell>
      </div>
    </PageWide>
  )
}

function AppMatrixPage() {
  const { mount, app } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <KvMatrixWorkspace
      mount={mount}
      app={app}
      search={search}
      onSearchChange={(updater) => {
        void navigate({ search: (prev) => updater(prev), replace: true })
      }}
    />
  )
}
