import { createFileRoute } from '@tanstack/react-router'
import { PkiView } from '@/features/engines/pki-view'
import { pkiSearchSchema } from '@/lib/router-search'

export const Route = createFileRoute('/_authenticated/engines/pki/$mount')({
  validateSearch: pkiSearchSchema,
  component: PkiPage,
})

function PkiPage() {
  const { mount } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <PkiView
      mount={mount}
      activeTab={search.tab ?? 'issue'}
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
