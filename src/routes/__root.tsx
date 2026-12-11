import { Suspense, lazy } from 'react'
import { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  Link,
  Outlet,
  type ErrorComponentProps,
} from '@tanstack/react-router'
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
              config={{ hideUntilHover: true }}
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
      gap={8}
      offset={16}
      mobileOffset={12}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-(--width) items-start gap-2.5 rounded-lg border border-hairline-strong bg-surface-elevated px-3.5 py-3 text-sm text-fg shadow-float',
          title: 'text-sm font-medium text-fg',
          description: 'mt-0.5 text-xs text-fg-muted',
          icon: 'mt-0.5 size-4 shrink-0 [&_svg]:size-4',
          success: '[&_[data-icon]]:text-success',
          error: '[&_[data-icon]]:text-danger',
          warning: '[&_[data-icon]]:text-warning',
          info: '[&_[data-icon]]:text-info',
          actionButton:
            'ml-auto h-7 shrink-0 rounded-md border border-hairline-strong px-2.5 text-xs font-medium text-fg hover:bg-surface-hover',
          cancelButton: 'h-7 shrink-0 rounded-md px-2.5 text-xs text-fg-muted hover:text-fg',
        },
      }}
    />
  )
}

function RootErrorComponent({ error, reset }: ErrorComponentProps) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div className="flex min-h-svh items-start justify-center bg-canvas px-4 pt-40 pb-16 text-fg sm:pt-52">
      <div className="flex w-full max-w-90 flex-col">
        <h1 className="text-xl font-medium text-fg">Something went wrong</h1>
        <p className="mt-2 font-mono text-xs break-words text-fg-muted">
          {message || 'An unexpected error occurred.'}
        </p>
        <div className="mt-6 flex items-center gap-2">
          <Button variant="secondary" onClick={reset}>
            Retry
          </Button>
          <Link to="/" className={buttonVariants()}>
            Go home
          </Link>
        </div>
      </div>
    </div>
  )
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-svh items-start justify-center bg-canvas px-4 pt-40 pb-16 text-fg sm:pt-52">
      <div className="flex w-full max-w-90 flex-col">
        <h1 className="text-xl font-medium text-fg">Page not found</h1>
        <p className="mt-2 text-sm text-fg-muted">The page at this address doesn't exist.</p>
        <div className="mt-6">
          <Link to="/" className={buttonVariants()}>
            Go home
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
