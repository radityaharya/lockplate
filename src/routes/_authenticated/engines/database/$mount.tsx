import { createFileRoute } from '@tanstack/react-router'
import { DatabaseView } from '@/features/engines/database-view'
import { dbSearchSchema } from '@/lib/router-search'

export const Route = createFileRoute('/_authenticated/engines/database/$mount')({
  validateSearch: dbSearchSchema,
  component: DatabasePage,
})

function DatabasePage() {
  const { mount } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <DatabaseView
      mount={mount}
      selectedRole={search.role}
      onSelectRole={(role) => {
        void navigate({
          search: (prev) => ({ ...prev, role }),
          replace: true,
        })
      }}
    />
  )
}
