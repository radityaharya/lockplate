import { createFileRoute } from '@tanstack/react-router'
import { TransitView } from '@/features/engines/transit-view'
import { transitSearchSchema } from '@/lib/router-search'

export const Route = createFileRoute('/_authenticated/engines/transit/$mount')({
  validateSearch: transitSearchSchema,
  component: TransitPage,
})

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
