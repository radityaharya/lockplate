import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import {
  Page,
  PageHeader,
  PageTabsList,
  PageTabsTrigger,
  TableShell,
} from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs } from '@/components/ui/tabs'
import { AccessView, type AccessTab } from '@/features/access/access-view'
import { getOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries } from '@/lib/openbao/queries'

const accessSearchSchema = z.object({
  tab: z
    .enum(['token', 'session', 'policies', 'capabilities', 'identities', 'auth', 'mounts'])
    .optional()
    .catch('token'),
  policy: z.string().optional().catch(undefined),
})

type AccessSearchTab = NonNullable<z.infer<typeof accessSearchSchema>['tab']>

function normalizeTab(tab: AccessSearchTab | undefined): AccessTab {
  if (tab === 'session' || tab === undefined) return 'token'
  return tab
}

export const Route = createFileRoute('/_authenticated/access')({
  validateSearch: accessSearchSchema,
  loaderDeps: ({ search }) => ({ tab: search.tab, policy: search.policy }),
  loader: async ({ context, deps }) => {
    const client = getOpenBaoClient(context.queryClient)
    try {
      await context.queryClient.ensureQueryData(baoQueries.self(client))
    } catch {
      return
    }
    const tab = normalizeTab(deps.tab as AccessSearchTab | undefined)
    if (tab === 'policies') {
      void context.queryClient.prefetchQuery(baoQueries.policies(client))
      if (deps.policy) {
        void context.queryClient.prefetchQuery(baoQueries.policy(client, deps.policy))
      }
    } else if (tab === 'identities') {
      void context.queryClient.prefetchQuery(baoQueries.identityEntities(client))
      void context.queryClient.prefetchQuery(baoQueries.identityGroups(client))
    } else if (tab === 'auth') {
      void context.queryClient.prefetchQuery(baoQueries.authMethods(client))
    } else if (tab === 'mounts') {
      void context.queryClient.prefetchQuery(baoQueries.sysMounts(client))
    }
  },
  pendingComponent: AccessPending,
  component: AccessPage,
})

const PENDING_TABS: Array<{ value: AccessTab; label: string }> = [
  { value: 'token', label: 'Token' },
  { value: 'policies', label: 'Policies' },
  { value: 'capabilities', label: 'Capabilities' },
  { value: 'identities', label: 'Identities' },
  { value: 'auth', label: 'Auth methods' },
  { value: 'mounts', label: 'Mounts' },
]

function AccessPending() {
  const search = Route.useSearch()
  const tab = normalizeTab(search.tab)

  return (
    <Page>
      <PageHeader title="Access control" />
      <Tabs value={tab}>
        <PageTabsList className="overflow-x-auto">
          {PENDING_TABS.map((item) => (
            <PageTabsTrigger
              key={item.value}
              value={item.value}
              tabIndex={-1}
              className="pointer-events-none shrink-0"
            >
              {item.label}
            </PageTabsTrigger>
          ))}
        </PageTabsList>
      </Tabs>
      <div className="pt-6">
        {tab === 'token' ? (
          <div className="rounded-lg border border-hairline px-4 py-3.5">
            <div className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="flex flex-col gap-1.5">
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-4 w-28" />
                </div>
              ))}
            </div>
          </div>
        ) : tab === 'capabilities' ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-10" />
            <div className="flex gap-2">
              <Skeleton className="h-8 flex-1" />
              <Skeleton className="h-8 w-20" />
            </div>
            <Skeleton className="mt-6 h-4 w-40" />
            <TableShell>
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex h-10 items-center border-t border-hairline px-3">
                  <Skeleton className="h-3.5 w-48" />
                </div>
              ))}
            </TableShell>
          </div>
        ) : (
          <TableShell>
            <div className="flex h-9 items-center gap-6 bg-surface-elevated px-3">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-20" />
            </div>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex h-10 items-center gap-6 border-t border-hairline px-3">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3.5 w-14" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            ))}
          </TableShell>
        )}
      </div>
    </Page>
  )
}

function AccessPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <AccessView
      activeTab={normalizeTab(search.tab)}
      selectedPolicy={search.policy}
      onTabChange={(tab) => {
        void navigate({
          search: (prev) => ({
            ...prev,
            tab: tab as AccessSearchTab,
            policy: tab === 'policies' ? prev.policy : undefined,
          }),
          replace: true,
        })
      }}
      onSelectPolicy={(policy) => {
        void navigate({
          search: (prev) => ({ ...prev, policy }),
          replace: true,
        })
      }}
      onInspectPolicy={(policy) => {
        void navigate({
          search: (prev) => ({ ...prev, tab: 'policies' as AccessSearchTab, policy }),
          replace: true,
        })
      }}
    />
  )
}
