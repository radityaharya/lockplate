import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHotkey } from '@tanstack/react-hotkeys'
import {
  ChevronDown,
  ChevronsUpDown,
  Database,
  ExternalLink,
  FileLock2,
  FolderTree,
  Globe,
  House,
  Keyboard,
  Layers,
  LogOut,
  Menu,
  Moon,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Stamp,
  Sun,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useTheme } from '@/components/theme-provider'
import {
  clearAuthSession,
  setAuthNamespace,
  useAuthSession,
  useOpenBaoClient,
  useTokenLease,
} from '@/features/auth/auth-store'
import { toast } from 'sonner'
import { baoQueries, categorizeMounts } from '@/lib/openbao/queries'
import { cn, formatDuration } from '@/lib/utils'
import { CommandPalette } from './command-palette'
import { NewApplicationDialog } from './new-application-dialog'
import { ShortcutsDialog } from './shortcuts-dialog'

const COLLAPSE_KEY = 'openbao-studio:sidebar-collapsed'

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

/** Small authored mark: a vault door — square body, offset bolt. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
      className={cn('size-5 shrink-0 text-fg', className)}
    >
      <rect
        x="2.5"
        y="2.5"
        width="15"
        height="15"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle cx="10" cy="10" r="3.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 10h4.5" stroke="var(--brand-accent)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const session = useAuthSession()
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()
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
  const [namespaceDialogOpen, setNamespaceDialogOpen] = useState(false)
  const [namespaceDraft, setNamespaceDraft] = useState(session?.namespace ?? '')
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

  const healthQuery = useQuery(baoQueries.health(client))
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
    mountsQuery.isPending || (activeMountIdx >= 0 && kvRootQueries[activeMountIdx]?.isPending)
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

  function handleSignOut() {
    clearAuthSession(queryClient)
    void navigate({ to: '/login', search: {} })
  }

  function openNewApp() {
    setNewAppOpen(true)
  }

  const displayName = tokenInfo?.display_name || 'token'
  const initials = displayName
    .replace(/^(token|userpass|oidc|ldap)-/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
  const isRoot = tokenInfo?.policies.includes('root') ?? false
  const narrow = collapsed && !mobileOpen

  const sidebar = (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-hairline bg-sidebar',
        narrow ? 'w-14' : 'w-60',
      )}
    >
      {/* Wordmark */}
      <div className={cn('flex h-14 items-center gap-2', narrow ? 'justify-center' : 'px-4')}>
        <Link to="/" className="flex min-w-0 items-center gap-2.5" title="OpenBao Studio">
          <BrandMark />
          {!narrow ? (
            <span className="truncate text-base font-semibold tracking-tight">OpenBao</span>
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

      <nav className="flex-1 overflow-y-auto px-2 pb-4" aria-label="Main">
        <div className="flex flex-col gap-px">
          {narrow ? (
            <NavButton
              icon={<Search />}
              label="Search"
              narrow
              onClick={() => setCommandOpen(true)}
            />
          ) : null}
          <NavLink to="/" icon={<House />} label="Home" active={pathname === '/'} narrow={narrow} />

          {/* Applications tree */}
          <div className="mt-px">
            {narrow ? (
              <NavButton
                icon={<FileLock2 />}
                label="Applications"
                narrow
                onClick={() => setCollapsed(false)}
              />
            ) : (
              <div className="group/apps flex h-8 items-center rounded-md pr-1 hover:bg-surface-hover">
                <button
                  type="button"
                  onClick={() => setAppsOpen((o) => !o)}
                  aria-expanded={appsOpen}
                  className="flex h-full flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-fg-muted outline-none group-hover/apps:text-fg focus-visible:ring-2 focus-visible:ring-accent/40 [&_svg]:size-4"
                >
                  <FileLock2 className="text-fg-subtle" />
                  <span className="flex-1 text-left">Applications</span>
                  <ChevronDown
                    className={cn(
                      'text-fg-subtle transition-transform duration-150',
                      !appsOpen && '-rotate-90',
                    )}
                  />
                </button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="size-6 opacity-0 group-hover/apps:opacity-100 focus-visible:opacity-100"
                  onClick={openNewApp}
                  aria-label="New application"
                  title="New application"
                >
                  <Plus />
                </Button>
              </div>
            )}

            {!narrow && appsOpen ? (
              <div className="mt-px ml-4 flex flex-col gap-px border-l border-hairline pl-2">
                {categorized.kvV2.length > 1 ? (
                  <Select
                    value={activeKvMount}
                    onValueChange={(val) => {
                      if (val) setSelectedKvMount(val)
                    }}
                  >
                    <SelectTrigger
                      aria-label="KV mount"
                      className="h-7 border-transparent bg-transparent px-2 font-mono text-xs text-fg-subtle hover:border-transparent hover:bg-surface-hover"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {categorized.kvV2.map((m) => (
                        <SelectItem key={m.mount} value={m.mount}>
                          <span className="font-mono">{m.mount}/</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}

                {appsLoading ? (
                  <div
                    className="flex flex-col gap-2.5 px-2 py-2"
                    aria-label="Loading applications"
                  >
                    {[70, 55, 80, 62].map((w) => (
                      <Skeleton key={w} className="h-3" style={{ width: `${w}%` }} />
                    ))}
                  </div>
                ) : activeMountApps.length === 0 ? (
                  <button
                    type="button"
                    onClick={openNewApp}
                    className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-fg-subtle hover:bg-surface-hover hover:text-fg"
                  >
                    <Plus className="size-3.5" /> New application
                  </button>
                ) : (
                  activeMountApps.map((app) => {
                    const active = pathname.startsWith(`/apps/${activeKvMount}/${app}`)
                    return (
                      <Link
                        key={app}
                        to="/apps/$mount/$app"
                        params={{ mount: activeKvMount, app }}
                        className={cn(
                          'flex h-8 items-center truncate rounded-md px-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                          active
                            ? 'bg-surface-hover font-medium text-fg'
                            : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
                        )}
                        aria-current={active ? 'page' : undefined}
                      >
                        {app}
                      </Link>
                    )
                  })
                )}
              </div>
            ) : null}
          </div>

          {/* Shared bundles tree */}
          <div className="mt-px">
            {narrow ? (
              <NavButton
                icon={<Layers />}
                label="Shared"
                narrow
                onClick={() => setCollapsed(false)}
              />
            ) : (
              <div className="group/shared flex h-8 items-center rounded-md pr-1 hover:bg-surface-hover">
                <button
                  type="button"
                  onClick={() => setSharedOpen((o) => !o)}
                  aria-expanded={sharedOpen}
                  className="flex h-full flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-fg-muted outline-none group-hover/shared:text-fg focus-visible:ring-2 focus-visible:ring-accent/40 [&_svg]:size-4"
                >
                  <Layers className="text-fg-subtle" />
                  <span className="flex-1 text-left">Shared</span>
                  <ChevronDown
                    className={cn(
                      'text-fg-subtle transition-transform duration-150',
                      !sharedOpen && '-rotate-90',
                    )}
                  />
                </button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="size-6 opacity-0 group-hover/shared:opacity-100 focus-visible:opacity-100"
                  onClick={() => setNewSharedOpen(true)}
                  aria-label="New shared bundle"
                  title="New shared bundle"
                >
                  <Plus />
                </Button>
              </div>
            )}

            {!narrow && sharedOpen ? (
              <div className="mt-px ml-4 flex flex-col gap-px border-l border-hairline pl-2">
                {activeMountShared.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setNewSharedOpen(true)}
                    className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-fg-subtle hover:bg-surface-hover hover:text-fg"
                  >
                    <Plus className="size-3.5" /> New shared bundle
                  </button>
                ) : (
                  activeMountShared.map((bundle) => {
                    const active = pathname.startsWith(`/shared/${activeKvMount}/${bundle}`)
                    return (
                      <Link
                        key={bundle}
                        to="/shared/$mount/$bundle"
                        params={{ mount: activeKvMount, bundle }}
                        className={cn(
                          'flex h-8 items-center truncate rounded-md px-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                          active
                            ? 'bg-surface-hover font-medium text-fg'
                            : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
                        )}
                        aria-current={active ? 'page' : undefined}
                      >
                        {bundle}
                      </Link>
                    )
                  })
                )}
              </div>
            ) : null}
          </div>

          {categorized.kvV2.map((m) => (
            <NavLink
              key={`browse-${m.mount}`}
              to="/kv/$mount/browse"
              params={{ mount: m.mount }}
              search={{ path: '' }}
              icon={<FolderTree />}
              label={categorized.kvV2.length > 1 ? `Browse ${m.mount}/` : 'Browse KV'}
              active={pathname.startsWith(`/kv/${m.mount}/browse`)}
              narrow={narrow}
            />
          ))}
        </div>

        {categorized.transit.length + categorized.pki.length + categorized.database.length > 0 ? (
          <div className="mt-5 flex flex-col gap-px">
            {!narrow ? (
              <GroupLabel>Engines</GroupLabel>
            ) : (
              <div className="mx-2 mb-2 h-px bg-hairline" />
            )}
            {categorized.transit.map((m) => (
              <NavLink
                key={`transit-${m.mount}`}
                to="/engines/transit/$mount"
                params={{ mount: m.mount }}
                icon={<RefreshCw />}
                label="Transit"
                hint={m.mount}
                active={pathname.startsWith(`/engines/transit/${m.mount}`)}
                narrow={narrow}
              />
            ))}
            {categorized.pki.map((m) => (
              <NavLink
                key={`pki-${m.mount}`}
                to="/engines/pki/$mount"
                params={{ mount: m.mount }}
                icon={<Stamp />}
                label="PKI"
                hint={m.mount}
                active={pathname.startsWith(`/engines/pki/${m.mount}`)}
                narrow={narrow}
              />
            ))}
            {categorized.database.map((m) => (
              <NavLink
                key={`db-${m.mount}`}
                to="/engines/database/$mount"
                params={{ mount: m.mount }}
                icon={<Database />}
                label="Database"
                hint={m.mount}
                active={pathname.startsWith(`/engines/database/${m.mount}`)}
                narrow={narrow}
              />
            ))}
          </div>
        ) : null}

        <div className="mt-5 flex flex-col gap-px">
          {!narrow ? (
            <GroupLabel>Organization</GroupLabel>
          ) : (
            <div className="mx-2 mb-2 h-px bg-hairline" />
          )}
          <NavLink
            to="/access"
            icon={<ShieldCheck />}
            label="Access control"
            active={pathname.startsWith('/access')}
            narrow={narrow}
          />
        </div>
      </nav>

      {/* Footer */}
      <div className="border-t border-hairline p-2">
        <div className={cn('mb-1 flex items-center', narrow ? 'flex-col gap-1' : 'gap-0.5')}>
          <NavButton
            icon={<PanelLeft />}
            label={collapsed ? 'Expand' : 'Collapse'}
            narrow={narrow}
            onClick={() => setCollapsed((c) => !c)}
            className="hidden md:flex"
          />
          {!narrow ? <div className="flex-1" /> : null}
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts  ?"
          >
            <Keyboard />
          </Button>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(
              'flex w-full cursor-pointer items-center gap-2.5 rounded-md p-1.5 text-left outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent/40',
              narrow && 'justify-center',
            )}
            aria-label="Account menu"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-hover text-xs font-medium text-fg">
              {initials || 'T'}
            </span>
            {!narrow ? (
              <>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm text-fg">{displayName}</span>
                  <span className="truncate text-2xs text-fg-subtle">
                    {isRoot ? 'root policy' : `${tokenInfo?.policies.length ?? 0} policies`}
                    {' · '}
                    <TokenTtl />
                  </span>
                </span>
                <ChevronsUpDown className="size-4 shrink-0 text-fg-subtle" />
              </>
            ) : null}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            {tokenInfo?.renewable ? (
              <DropdownMenuItem onClick={() => void renewNow()} disabled={isRenewing}>
                <RefreshCw className={cn(isRenewing && 'animate-spin')} />
                Renew token
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onClick={() => {
                setNamespaceDraft(session?.namespace ?? '')
                setNamespaceDialogOpen(true)
              }}
            >
              <Globe />
              <span className="flex-1">Namespace</span>
              <span className="max-w-24 truncate font-mono text-2xs text-fg-subtle">
                {session?.namespace || 'root'}
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={toggleTheme}>
              {theme === 'dark' ? <Sun /> : <Moon />}
              {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => window.open('/legacy-ui/', '_blank', 'noopener,noreferrer')}
            >
              <ExternalLink />
              OpenBao legacy UI
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <div className="flex items-center justify-between px-2 py-1.5 text-xs text-fg-subtle">
              <span>Server</span>
              <span className="flex items-center gap-1.5 font-mono">
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    healthQuery.data && !healthQuery.data.sealed ? 'bg-success' : 'bg-warning',
                  )}
                />
                {healthQuery.data ? `v${healthQuery.data.version}` : '—'}
              </span>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onClick={handleSignOut}>
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  )

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-canvas text-fg">
      {/* Desktop sidebar */}
      <div className="hidden md:flex">{sidebar}</div>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative">{sidebar}</div>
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
          <span className="text-sm font-semibold">OpenBao</span>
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

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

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

      <Dialog open={namespaceDialogOpen} onOpenChange={setNamespaceDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Switch namespace</DialogTitle>
            <DialogDescription>
              Sends <code className="font-mono text-fg">X-Vault-Namespace</code> on every request
              without signing out. Leave blank for the root namespace.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const nextNs = namespaceDraft.trim() || undefined
              setAuthNamespace(nextNs, queryClient)
              setNamespaceDialogOpen(false)
              toast.success(
                nextNs ? `Switched namespace to ${nextNs}` : 'Switched to root namespace',
              )
              void navigate({ to: '/' })
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="switch-namespace-input">Namespace path</Label>
              <Input
                id="switch-namespace-input"
                value={namespaceDraft}
                onChange={(e) => setNamespaceDraft(e.target.value)}
                placeholder="admin/engineering"
                className="font-mono"
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button variant="ghost" size="sm" onClick={() => setNamespaceDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Apply namespace
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function TokenTtl() {
  const { remainingSeconds } = useTokenLease({ tick: true })
  return (
    <span className="font-mono tabular-nums">
      {remainingSeconds !== null ? formatDuration(remainingSeconds) : 'no expiry'}
    </span>
  )
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return <div className="px-2 pb-1 text-xs font-medium text-fg-subtle">{children}</div>
}

const navItemClass =
  'flex h-8 items-center gap-2.5 rounded-md px-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40 [&_svg]:size-4 [&_svg]:shrink-0'

interface NavLinkProps {
  to: string
  params?: Record<string, string>
  search?: Record<string, string>
  icon: React.ReactNode
  label: string
  hint?: string
  active: boolean
  narrow: boolean
  className?: string
}

function NavLink({
  to,
  params,
  search,
  icon,
  label,
  hint,
  active,
  narrow,
  className,
}: NavLinkProps) {
  // Route-agnostic nav item: the router validates `to` at runtime; params/search are plain strings.
  const linkProps = { to, params, search } as React.ComponentProps<typeof Link>
  return (
    <Link
      {...linkProps}
      title={narrow ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(
        navItemClass,
        active
          ? 'bg-surface-hover text-fg [&_svg]:text-fg'
          : 'text-fg-muted hover:bg-surface-hover hover:text-fg [&_svg]:text-fg-subtle',
        narrow && 'justify-center px-0',
        className,
      )}
    >
      {icon}
      {!narrow ? (
        <>
          <span className="flex-1 truncate">{label}</span>
          {hint ? <span className="font-mono text-2xs text-fg-subtle">{hint}/</span> : null}
        </>
      ) : null}
    </Link>
  )
}

function NavButton({
  icon,
  label,
  narrow,
  onClick,
  className,
}: {
  icon: React.ReactNode
  label: string
  narrow: boolean
  onClick: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={narrow ? label : undefined}
      aria-label={label}
      className={cn(
        navItemClass,
        'cursor-pointer text-fg-muted hover:bg-surface-hover hover:text-fg [&_svg]:text-fg-subtle',
        narrow && 'w-full justify-center px-0',
        className,
      )}
    >
      {icon}
      {!narrow ? <span className="truncate">{label}</span> : null}
    </button>
  )
}

export { Kbd }
