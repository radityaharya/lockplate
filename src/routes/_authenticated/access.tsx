import { createFileRoute } from '@tanstack/react-router'
import { AccessView } from '@/features/access/access-view'
import { accessSearchSchema } from '@/lib/router-search'

export const Route = createFileRoute('/_authenticated/access')({
  validateSearch: accessSearchSchema,
  component: AccessPage,
})

function AccessPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <AccessView
      activeTab={search.tab ?? 'session'}
      selectedPolicy={search.policy}
      onTabChange={(tab) => {
        void navigate({
          search: (prev) => ({ ...prev, tab }),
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
          search: (prev) => ({ ...prev, tab: 'policies', policy }),
          replace: true,
        })
      }}
    />
  )
}
