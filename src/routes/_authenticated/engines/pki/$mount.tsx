import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { Page, PageHeader } from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import { getOpenBaoClient } from '@/features/auth/auth-store'
import { PkiView } from '@/features/engines/pki-view'
import { baoQueries } from '@/lib/openbao/queries'
import { normalizeMountPath } from '@/lib/utils'

const pkiSearchSchema = z.object({
  tab: z.enum(['certs', 'issue', 'roles', 'ca']).optional().catch('certs'),
  role: z.string().optional().catch(undefined),
  serial: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/_authenticated/engines/pki/$mount')({
  validateSearch: pkiSearchSchema,
  loaderDeps: ({ search }) => ({ tab: search.tab }),
  loader: async ({ context, params, deps }) => {
    const client = getOpenBaoClient(context.queryClient)
    const mount = normalizeMountPath(params.mount)
    const tab = deps.tab ?? 'certs'
    if (tab === 'issue' || tab === 'roles') {
      await context.queryClient.ensureQueryData(baoQueries.pkiRoles(client, mount))
      void context.queryClient.prefetchQuery(baoQueries.pkiCerts(client, mount))
    } else if (tab === 'ca') {
      await context.queryClient.ensureQueryData(baoQueries.pkiIssuer(client, mount))
      void context.queryClient.prefetchQuery(baoQueries.pkiCrl(client, mount))
    } else {
      await context.queryClient.ensureQueryData(baoQueries.pkiCerts(client, mount))
      void context.queryClient.prefetchQuery(baoQueries.pkiRoles(client, mount))
    }
  },
  pendingComponent: PkiPending,
  component: PkiPage,
})

const TAB_LABELS = ['Certificates', 'Issue', 'Roles', 'CA'] as const

function PkiPending() {
  const { mount } = Route.useParams()
  return (
    <Page>
      <PageHeader context={`${normalizeMountPath(mount)} /`} title="PKI" />
      <div className="relative -mx-4 mt-5 flex items-end gap-1 border-b border-hairline px-2 sm:-mx-8 sm:px-6">
        {TAB_LABELS.map((label) => (
          <span key={label} className="inline-flex h-10 items-center px-2.5 text-sm text-fg-muted">
            {label}
          </span>
        ))}
      </div>
      <div className="space-y-3 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-8 w-36" />
        </div>
        <div className="overflow-hidden rounded-lg border border-hairline">
          <Skeleton className="h-9 w-full rounded-none" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex h-10 items-center gap-4 border-t border-hairline px-3">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-10" />
            </div>
          ))}
        </div>
      </div>
    </Page>
  )
}

function PkiPage() {
  const { mount } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <PkiView
      mount={mount}
      activeTab={search.tab ?? 'certs'}
      selectedRole={search.role}
      selectedSerial={search.serial}
      onSearchChange={(next) => {
        void navigate({
          search: (prev) => ({ ...prev, ...next }),
          replace: true,
        })
      }}
    />
  )
}
