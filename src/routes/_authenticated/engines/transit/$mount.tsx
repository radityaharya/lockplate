import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { Page, PageHeader } from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import { getOpenBaoClient } from '@/features/auth/auth-store'
import { TransitView } from '@/features/engines/transit-view'
import { baoQueries } from '@/lib/openbao/queries'
import { normalizeMountPath } from '@/lib/utils'

const transitSearchSchema = z.object({
  key: z.string().optional().catch(undefined),
  op: z
    .enum(['encrypt', 'decrypt', 'sign', 'verify', 'hmac', 'rewrap'])
    .optional()
    .catch('encrypt'),
})

export const Route = createFileRoute('/_authenticated/engines/transit/$mount')({
  validateSearch: transitSearchSchema,
  loaderDeps: ({ search }) => ({ key: search.key }),
  loader: async ({ context, params, deps }) => {
    const client = getOpenBaoClient(context.queryClient)
    const mount = normalizeMountPath(params.mount)
    await context.queryClient.ensureQueryData(baoQueries.transitKeys(client, mount))
    if (deps.key) {
      void context.queryClient.prefetchQuery(baoQueries.transitKey(client, mount, deps.key))
    }
  },
  pendingComponent: TransitPending,
  component: TransitPage,
})

function TransitPending() {
  const { mount } = Route.useParams()
  return (
    <Page>
      <PageHeader context={`${normalizeMountPath(mount)} /`} title="Transit" />
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-3">
          <Skeleton className="h-4 w-10" />
          <Skeleton className="h-8 w-full" />
          <div className="overflow-hidden rounded-lg border border-hairline">
            <Skeleton className="h-9 w-full rounded-none" />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex h-10 items-center gap-3 border-t border-hairline px-3">
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-6" />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-8">
          <div className="space-y-3">
            <Skeleton className="h-4 w-32" />
            <div className="grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="space-y-1.5">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-28" />
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-8 w-80 max-w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        </div>
      </div>
    </Page>
  )
}

function TransitPage() {
  const { mount } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <TransitView
      mount={mount}
      selectedKey={search.key}
      activeOp={search.op}
      onSearchChange={(next) => {
        void navigate({
          search: (prev) => ({ ...prev, ...next }),
          replace: true,
        })
      }}
    />
  )
}
