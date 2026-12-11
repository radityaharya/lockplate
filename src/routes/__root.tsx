import { Suspense, lazy } from 'react'
import { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  Link,
  Outlet,
  type ErrorComponentProps,
} from '@tanstack/react-router'
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react'
import { Toaster } from 'sonner'
import { ThemeProvider, useTheme } from '@/components/theme-provider'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Button, buttonVariants } from '@/components/ui/button'

export interface RouterContext {
  queryClient: QueryClient
}

const DevtoolsLazy = import.meta.env.DEV
  ? lazy(async () => {
      const [{ TanStackDevtools }, { ReactQueryDevtoolsPanel }, { TanStackRouterDevtoolsPanel }] =
        await Promise.all([
          import('@tanstack/react-devtools'),
          import('@tanstack/react-query-devtools'),
          import('@tanstack/react-router-devtools'),
        ])

      return {
        default: function AppDevtools() {
          return (
            <TanStackDevtools
              plugins={[
                {
                  name: 'TanStack Query',
                  render: <ReactQueryDevtoolsPanel />,
                },
                {
                  name: 'TanStack Router',
                  render: <TanStackRouterDevtoolsPanel />,
                },
              ]}
            />
          )
        },
      }
    })
  : null

function RootToaster() {
  const { theme } = useTheme()
  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      richColors
      closeButton
      toastOptions={{
        className: 'border border-hairline bg-surface-elevated text-fg',
      }}
    />
  )
}

function RootErrorComponent({ error, reset }: ErrorComponentProps) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6 text-fg">
      <div className="w-full max-w-md rounded-2xl border border-danger/30 bg-surface p-6 shadow-2xl">
        <div className="mb-3 flex items-center gap-2.5 text-danger">
          <AlertTriangle className="size-5" />
          <h1 className="text-base font-semibold">Application Error</h1>
        </div>
        <p className="mb-4 rounded-lg border border-hairline bg-canvas/70 p-3 font-mono text-xs text-fg-muted break-words">
          {message || 'An unexpected error occurred.'}
        </p>
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" onClick={reset}>
            <RefreshCw className="size-3.5" />
            Retry
          </Button>
          <Link to="/" className={buttonVariants()}>
            Go Home
          </Link>
        </div>
      </div>
    </div>
  )
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6 text-fg">
      <div className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-6 text-center shadow-xl">
        <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl border border-hairline bg-surface-elevated text-fg-muted">
          <ShieldAlert className="size-5" />
        </div>
        <h1 className="text-base font-semibold">Route Not Found</h1>
        <p className="mt-1 text-xs text-fg-muted">
          The requested path does not exist in OpenBao Studio.
        </p>
        <div className="mt-5 flex justify-center">
          <Link to="/" className={buttonVariants()}>
            Return to Control Plane
          </Link>
        </div>
      </div>
    </div>
  )
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: function RootLayout() {
    return (
      <ThemeProvider>
        <TooltipProvider delay={250}>
          <Outlet />
          <RootToaster />
          {DevtoolsLazy ? (
            <Suspense fallback={null}>
              <DevtoolsLazy />
            </Suspense>
          ) : null}
        </TooltipProvider>
      </ThemeProvider>
    )
  },
  errorComponent: RootErrorComponent,
  notFoundComponent: NotFoundComponent,
})
