import { createFileRoute, Navigate, Outlet, redirect, useLocation } from '@tanstack/react-router'
import { AppShell } from '@/components/layout/app-shell'
import { getAuthSession, useAuthSession } from '@/features/auth/auth-store'

export const Route = createFileRoute('/_authenticated')({
  beforeLoad: ({ location }) => {
    const session = getAuthSession()
    if (!session?.token) {
      throw redirect({
        to: '/login',
        search: {
          redirect: location.href,
        },
      })
    }
  },
  component: function AuthenticatedLayout() {
    const session = useAuthSession()
    const location = useLocation()

    if (!session?.token) {
      return <Navigate to="/login" search={{ redirect: location.href }} replace />
    }

    return (
      <AppShell>
        <Outlet />
      </AppShell>
    )
  },
})
