import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { Page, PageHeader } from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import { getOpenBaoClient } from '@/features/auth/auth-store'
import { DatabaseView } from '@/features/engines/database-view'
import { baoQueries } from '@/lib/openbao/queries'
import { normalizeMountPath } from '@/lib/utils'

const dbSearchSchema = z.object({
  tab: z.enum(['roles', 'credentials']).optional().catch('roles'),
  role: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/_authenticated/engines/database/$mount')({
  validateSearch: dbSearchSchema,
  loader: async ({ context, params }) => {
    const client = getOpenBaoClient(context.queryClient)
    await context.queryClient.ensureQueryData(
      baoQueries.dbRoles(client, normalizeMountPath(params.mount)),
    )
  },
  pendingComponent: DatabasePending,
  component: DatabasePage,
})

function DatabasePending() {
  const { mount } = Route.useParams()
  return (
    <Page>
      <PageHeader context={`${normalizeMountPath(mount)} /`} title="Database" />
      <div className="relative -mx-4 mt-5 flex items-end gap-1 border-b border-hairline px-2 sm:-mx-8 sm:px-6">
        {(['Roles', 'Credentials'] as const).map((label) => (
          <span key={label} className="inline-flex h-10 items-center px-2.5 text-sm text-fg-muted">
            {label}
          </span>
        ))}
      </div>
      <div className="overflow-hidden rounded-lg border border-hairline pt-6">
        <Skeleton className="h-9 w-full rounded-none" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex h-10 items-center gap-4 border-t border-hairline px-3">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </Page>
  )
}

function DatabasePage() {
  const { mount } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <DatabaseView
      mount={mount}
      activeTab={search.tab ?? 'roles'}
      selectedRole={search.role}
      onSearchChange={(next) => {
        void navigate({
          search: (prev) => ({ ...prev, ...next }),
          replace: true,
        })
      }}
    />
  )
}
