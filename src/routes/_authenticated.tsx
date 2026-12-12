import { useEffect } from 'react'
import { createFileRoute, Outlet, redirect, useLocation, useNavigate } from '@tanstack/react-router'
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
    const navigate = useNavigate()
    const hasToken = Boolean(session?.token)

    useEffect(() => {
      if (!hasToken && !location.pathname.startsWith('/login')) {
        void navigate({ to: '/login', search: { redirect: location.href }, replace: true })
      }
    }, [hasToken, location.href, location.pathname, navigate])

    if (!hasToken) {
      return null
    }

    return (
      <AppShell>
        <Outlet />
      </AppShell>
    )
  },
})
