import { useEffect, useMemo, useState } from 'react'
import { Link, useRouter, useRouterState } from '@tanstack/react-router'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useHotkey } from '@tanstack/react-hotkeys'
import { Menu, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { useOpenBaoClient, useTokenLease } from '@/features/auth/auth-store'
import { baoQueries, categorizeMounts } from '@/lib/openbao/queries'
import { cn } from '@/lib/utils'
import { BrandMark } from './brand-mark'
import { CommandPalette } from './command-palette'
import { NewApplicationDialog } from './new-application-dialog'
import { SessionRiskBanner } from './session-risk-banner'
import { SidebarFooter } from './sidebar-footer'
import { SidebarNav } from './sidebar-nav'

const COLLAPSE_KEY = 'lockplate:sidebar-collapsed'

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const client = useOpenBaoClient()
  const { tokenInfo, isRenewing, renewNow } = useTokenLease({ tick: false, autoRenew: true })
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const [collapsed, setCollapsed] = useState(readCollapsed)
  // Mobile drawer is open only for the path it was opened on, so navigating closes it.
  const [mobileOpenAt, setMobileOpenAt] = useState<string | null>(null)
  const mobileOpen = mobileOpenAt === pathname
  const setMobileOpen = (open: boolean) => setMobileOpenAt(open ? pathname : null)
  const [appsOpen, setAppsOpen] = useState(true)
  const [sharedOpen, setSharedOpen] = useState(true)
  const [commandOpen, setCommandOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [newAppOpen, setNewAppOpen] = useState(false)
  const [newSharedOpen, setNewSharedOpen] = useState(false)
  const [selectedKvMount, setSelectedKvMount] = useState<string | null>(null)

  const router = useRouter()

  // Warm every route's code chunk once the browser is idle, so the first visit to any
  // page never shows a blank pane while its JS loads.
  useEffect(() => {
    const warm = () => {
      for (const route of Object.values(router.routesById)) {
        if (route) void router.loadRouteChunk(route)?.catch(() => undefined)
      }
    }
    const id = setTimeout(warm, 400)
    return () => clearTimeout(id)
  }, [router])

  const mountsQuery = useQuery(baoQueries.mounts(client))

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0')
    } catch {
      /* storage unavailable: preference is per-session */
    }
  }, [collapsed])

  const categorized = useMemo(
    () => categorizeMounts(mountsQuery.data?.secret ?? {}),
    [mountsQuery.data],
  )

  const activeKvMount =
    selectedKvMount && categorized.kvV2.some((m) => m.mount === selectedKvMount)
      ? selectedKvMount
      : (categorized.kvV2[0]?.mount ?? 'secret')

  const kvRootQueries = useQueries({
    queries: categorized.kvV2.map((m) => baoQueries.kvList(client, m.mount, '')),
  })

  const kvSharedQueries = useQueries({
    queries: categorized.kvV2.map((m) => baoQueries.kvList(client, m.mount, 'shared')),
  })

  const appsByMount = useMemo(() => {
    return categorized.kvV2.map((m, idx) => {
      const keys = kvRootQueries[idx]?.data ?? []
      const apps = keys
        .filter((k) => k.endsWith('/'))
        .map((k) => k.slice(0, -1))
        .filter((k) => k !== 'shared')
        .sort((a, b) => a.localeCompare(b))
      return { mount: m.mount, apps }
    })
  }, [categorized.kvV2, kvRootQueries])

  const sharedByMount = useMemo(() => {
    return categorized.kvV2.map((m, idx) => {
      const keys = kvSharedQueries[idx]?.data ?? []
      const bundles = keys
        .filter((k) => k.endsWith('/'))
        .map((k) => k.slice(0, -1))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b))
      return { mount: m.mount, bundles }
    })
  }, [categorized.kvV2, kvSharedQueries])

  const activeMountIdx = categorized.kvV2.findIndex((m) => m.mount === activeKvMount)
  const appsLoading =
    mountsQuery.isPending ||
    (activeMountIdx >= 0 && Boolean(kvRootQueries[activeMountIdx]?.isPending))
  const activeMountApps = appsByMount.find((g) => g.mount === activeKvMount)?.apps ?? []
  const activeMountShared = sharedByMount.find((g) => g.mount === activeKvMount)?.bundles ?? []

  useHotkey('Mod+K', (event) => {
    event.preventDefault()
    setCommandOpen((prev) => !prev)
  })

  useHotkey('Mod+B', (event) => {
    event.preventDefault()
    setCollapsed((prev) => !prev)
  })

  useHotkey('?', (event) => {
    const tag = (event.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA') return
    event.preventDefault()
    setShortcutsOpen((prev) => !prev)
  })

  function openNewApp() {
    setNewAppOpen(true)
  }

  const narrow = collapsed && !mobileOpen

  const renderSidebar = (showShortcutsDialog: boolean) => (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-hairline bg-sidebar',
        narrow ? 'w-14' : 'w-60',
      )}
    >
      {/* Wordmark */}
      <div className={cn('flex h-14 items-center gap-2', narrow ? 'justify-center' : 'px-4')}>
        <Link to="/" className="flex min-w-0 items-center gap-2.5" title="Lockplate">
          <BrandMark />
          {!narrow ? (
            <span className="truncate text-base font-semibold tracking-tight">Lockplate</span>
          ) : null}
        </Link>
        {!narrow ? (
          <Button
            size="icon-sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => setCommandOpen(true)}
            aria-label="Search (⌘K)"
            title="Search  ⌘K"
          >
            <Search />
          </Button>
        ) : null}
      </div>

      <SidebarNav
        narrow={narrow}
        pathname={pathname}
        mounts={categorized}
        activeKvMount={activeKvMount}
        appsLoading={appsLoading}
        activeMountApps={activeMountApps}
        activeMountShared={activeMountShared}
        appsOpen={appsOpen}
        sharedOpen={sharedOpen}
        onToggleApps={() => setAppsOpen((o) => !o)}
        onToggleShared={() => setSharedOpen((o) => !o)}
        onSelectMount={setSelectedKvMount}
        onOpenCommand={() => setCommandOpen(true)}
        onNewApp={openNewApp}
        onNewShared={() => setNewSharedOpen(true)}
        onExpand={() => setCollapsed(false)}
      />

      <SidebarFooter
        narrow={narrow}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        shortcutsOpen={shortcutsOpen}
        onShortcutsOpenChange={setShortcutsOpen}
        showShortcutsDialog={showShortcutsDialog}
        tokenInfo={tokenInfo}
        isRenewing={isRenewing}
        renewNow={renewNow}
      />
    </aside>
  )

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-canvas text-fg">
      {/* Desktop sidebar */}
      <div className="hidden md:flex">{renderSidebar(!mobileOpen)}</div>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative">{renderSidebar(true)}</div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline px-3 md:hidden">
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu />
          </Button>
          <BrandMark className="size-4" />
          <span className="text-sm font-semibold">Lockplate</span>
          <Button
            size="icon-sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => setCommandOpen(true)}
            aria-label="Search"
          >
            <Search />
          </Button>
        </div>

        <SessionRiskBanner tokenInfo={tokenInfo} />

        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-canvas">
          {children}
        </main>
      </div>

      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        appsByMount={appsByMount}
        sharedByMount={sharedByMount}
        transitMounts={categorized.transit}
        pkiMounts={categorized.pki}
        dbMounts={categorized.database}
        kvMounts={categorized.kvV2}
        onRenewToken={() => void renewNow()}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <NewApplicationDialog
        open={newAppOpen}
        onOpenChange={setNewAppOpen}
        mounts={categorized.kvV2.map((m) => m.mount)}
        defaultMount={activeKvMount}
        existingApps={(m) => appsByMount.find((g) => g.mount === m)?.apps ?? []}
      />

      <NewApplicationDialog
        open={newSharedOpen}
        onOpenChange={setNewSharedOpen}
        kind="shared"
        mounts={categorized.kvV2.map((m) => m.mount)}
        defaultMount={activeKvMount}
        existingApps={(m) => sharedByMount.find((g) => g.mount === m)?.bundles ?? []}
      />
    </div>
  )
}

export { BrandMark }
export { Kbd }
