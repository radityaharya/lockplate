import { createFileRoute } from '@tanstack/react-router'
import { PageWide } from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import { KvBrowserView } from '@/features/kv-browser/kv-browser-view'
import { getOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries } from '@/lib/openbao/queries'
import { browseSearchSchema } from '@/lib/router-search'
import { normalizeSubPath } from '@/lib/utils'

export const Route = createFileRoute('/_authenticated/kv/$mount/browse')({
  validateSearch: browseSearchSchema,
  loaderDeps: ({ search }) => ({
    path: search.path ?? '',
    secret: search.secret ?? '',
  }),
  loader: async ({ context, params, deps }) => {
    const client = getOpenBaoClient(context.queryClient)
    const mount = params.mount
    const path = normalizeSubPath(deps.path)
    try {
      await context.queryClient.ensureQueryData(baoQueries.kvList(client, mount, path))
      if (deps.secret) {
        const cleanSecret = normalizeSubPath(deps.secret)
        const secretPath =
          cleanSecret.includes('/') || !path ? cleanSecret : `${path}/${cleanSecret}`
        await Promise.allSettled([
          context.queryClient.ensureQueryData(baoQueries.kvSecret(client, mount, secretPath)),
          context.queryClient.ensureQueryData(baoQueries.kvMetadata(client, mount, secretPath)),
        ])
      }
    } catch {
      // The view renders its own list/secret error states.
    }
  },
  pendingComponent: BrowsePending,
  component: KvBrowserPage,
})

function BrowsePending() {
  return (
    <PageWide>
      <div className="flex items-start justify-between gap-6">
        <Skeleton className="h-8 w-44" />
        <div className="flex gap-2">
          <Skeleton className="h-7 w-20" />
          <Skeleton className="h-7 w-28" />
        </div>
      </div>
      <Skeleton className="mt-5 h-5 w-72" />
      <div className="mt-4 grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div>
          <Skeleton className="h-8 w-full" />
          <div
            className="mt-3 overflow-hidden rounded-lg border border-hairline bg-row"
            aria-hidden
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex h-9 items-center px-3">
                <Skeleton className="h-4 w-2/3" />
              </div>
            ))}
          </div>
        </div>
        <div aria-hidden>
          <Skeleton className="h-6 w-64" />
          <div className="mt-5 grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <Skeleton className="h-3 w-14" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
          <div className="mt-6 overflow-hidden rounded-lg border border-hairline bg-row">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="flex h-10 items-center gap-4 border-t border-hairline px-3 first:border-t-0"
              >
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-48" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </PageWide>
  )
}

function KvBrowserPage() {
  const { mount } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <KvBrowserView
      mount={mount}
      path={search.path ?? ''}
      selectedSecret={search.secret}
      onNavigate={(next) => {
        void navigate({
          search: () => ({
            path: next.path || undefined,
            secret: next.secret || undefined,
          }),
        })
      }}
    />
  )
}
