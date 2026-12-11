import { createFileRoute } from '@tanstack/react-router'
import { KvBrowserView } from '@/features/kv-browser/kv-browser-view'
import { browseSearchSchema } from '@/lib/router-search'

export const Route = createFileRoute('/_authenticated/kv/$mount/browse')({
  validateSearch: browseSearchSchema,
  component: KvBrowserPage,
})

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
