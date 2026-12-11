import { useMemo, useState } from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHotkey } from '@tanstack/react-hotkeys'
import {
  ChevronRight,
  Clock,
  Command as CommandIcon,
  Database,
  ExternalLink,
  FileCode2,
  FolderTree,
  Keyboard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Stamp,
  Sun,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { useTheme } from '@/components/theme-provider'
import { clearAuthSession, useOpenBaoClient, useTokenLease } from '@/features/auth/auth-store'
import { baoQueries, baoQueryKeys, categorizeMounts } from '@/lib/openbao/queries'
import { cn, formatDuration } from '@/lib/utils'
import { CommandPalette } from './command-palette'
import { ShortcutsDialog } from './shortcuts-dialog'

export function AppShell({ children }: { children: React.ReactNode }) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()
  const { tokenInfo, isRenewing, renewNow } = useTokenLease({ tick: false, autoRenew: true })
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const [collapsed, setCollapsed] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [newAppOpen, setNewAppOpen] = useState(false)
  const [newAppName, setNewAppName] = useState('')
  const [newAppMount, setNewAppMount] = useState('secret')
  const [newAppEnv, setNewAppEnv] = useState('development')
  const [creatingApp, setCreatingApp] = useState(false)
  const [selectedKvMount, setSelectedKvMount] = useState<string | null>(null)

  const healthQuery = useQuery(baoQueries.health(client))
  const mountsQuery = useQuery(baoQueries.mounts(client))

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

  const appsByMount = useMemo(() => {
    return categorized.kvV2.map((m, idx) => {
      const keys = kvRootQueries[idx]?.data ?? []
      // Folders end with '/'; filter clean app folders and skip 'shared/' infra bucket from top-level app pills unless needed
      const apps = keys
        .filter((k) => k.endsWith('/'))
        .map((k) => k.slice(0, -1))
        .filter((k) => k !== 'shared')
        .sort((a, b) => a.localeCompare(b))
      return { mount: m.mount, apps }
    })
  }, [categorized.kvV2, kvRootQueries])

  const activeMountApps = appsByMount.find((g) => g.mount === activeKvMount)?.apps ?? []

  useHotkey('Mod+K', (event) => {
    event.preventDefault()
    setCommandOpen((prev) => !prev)
  })

  useHotkey('?', (event) => {
    const tag = (event.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA') return
    event.preventDefault()
    setShortcutsOpen((prev) => !prev)
  })

  async function handleCreateApp(e: React.FormEvent) {
    e.preventDefault()
    const cleanApp = newAppName.trim().replace(/^\/+|\/+$/g, '')
    const cleanEnv = newAppEnv.trim().replace(/^\/+|\/+$/g, '')
    if (!cleanApp || !cleanEnv) {
      toast.error('Application name and initial environment are required')
      return
    }
    setCreatingApp(true)
    try {
      await client.writeKvSecret({
        mount: newAppMount,
        path: `${cleanApp}/${cleanEnv}`,
        data: {
          APP_ENV: cleanEnv,
        },
        cas: 0,
      })
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(newAppMount, '') })
      setNewAppOpen(false)
      setNewAppName('')
      toast.success(`Created ${cleanApp} (${cleanEnv})`)
      void navigate({
        to: '/apps/$mount/$app',
        params: { mount: newAppMount, app: cleanApp },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create application')
    } finally {
      setCreatingApp(false)
    }
  }

  function handleSignOut() {
    clearAuthSession(queryClient)
    void navigate({ to: '/login', search: {} })
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-fg">
      {/* Sidebar */}
      <aside
        className={cn(
          'flex h-full shrink-0 flex-col border-r border-hairline bg-surface/95 transition-[width] duration-200',
          collapsed ? 'w-16' : 'w-68',
        )}
      >
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between border-b border-hairline px-3.5">
          <Link to="/" className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-accent/40 bg-accent-soft text-accent shadow-xs">
              <Shield className="size-4" />
            </div>
            {!collapsed ? (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold tracking-tight">
                    OpenBao Studio
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-fg-muted">
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      healthQuery.data && !healthQuery.data.sealed ? 'bg-success' : 'bg-warning',
                    )}
                  />
                  <span className="truncate font-mono">
                    {healthQuery.data ? `v${healthQuery.data.version}` : 'connecting…'}
                  </span>
                </div>
              </div>
            ) : null}
          </Link>
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </Button>
        </div>

        {/* Command Palette Trigger */}
        <div className="px-3 pt-3 pb-2">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className={cn(
              'flex w-full cursor-pointer items-center justify-between rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-xs text-fg-muted transition-colors hover:border-hairline-strong hover:text-fg',
              collapsed && 'justify-center px-0',
            )}
          >
            <span className="flex items-center gap-2">
              <CommandIcon className="size-3.5 text-accent" />
              {!collapsed ? <span>Quick Jump…</span> : null}
            </span>
            {!collapsed ? <Kbd>⌘K</Kbd> : null}
          </button>
        </div>

        {/* Navigation Sections */}
        <div className="flex-1 space-y-5 overflow-y-auto px-2.5 py-2">
          {/* Overview */}
          <div className="space-y-0.5">
            <SidebarLink
              to="/"
              active={pathname === '/'}
              collapsed={collapsed}
              icon={<LayoutDashboard className="size-4" />}
              label="Control Plane"
            />
          </div>

          {/* KV Applications */}
          <div className="space-y-1.5">
            {!collapsed ? (
              <div className="flex items-center justify-between px-2">
                <span className="text-[10px] font-semibold tracking-wider text-fg-subtle uppercase">
                  Applications
                </span>
                <div className="flex items-center gap-1">
                  {categorized.kvV2.length > 1 ? (
                    <Select
                      value={activeKvMount}
                      onValueChange={(val) => {
                        if (val) setSelectedKvMount(val)
                      }}
                    >
                      <SelectTrigger className="h-5.5 border-none bg-transparent px-1.5 font-mono text-[10px] text-fg-muted hover:bg-surface-elevated">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {categorized.kvV2.map((m) => (
                          <SelectItem key={m.mount} value={m.mount}>
                            {m.mount}/
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="size-5.5"
                    onClick={() => {
                      setNewAppMount(activeKvMount)
                      setNewAppOpen(true)
                    }}
                    title="New Application"
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="space-y-0.5">
              {activeMountApps.map((app) => {
                const targetPath = `/apps/${activeKvMount}/${app}`
                const active = pathname.startsWith(targetPath)
                return (
                  <Link
                    key={app}
                    to="/apps/$mount/$app"
                    params={{ mount: activeKvMount, app }}
                    className={cn(
                      'group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-accent-soft text-accent'
                        : 'text-fg-muted hover:bg-surface-elevated hover:text-fg',
                      collapsed && 'justify-center px-0',
                    )}
                    title={app}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <KeyRound
                        className={cn(
                          'size-3.5 shrink-0',
                          active ? 'text-accent' : 'text-fg-subtle group-hover:text-fg-muted',
                        )}
                      />
                      {!collapsed ? <span className="truncate">{app}</span> : null}
                    </span>
                    {!collapsed && active ? (
                      <ChevronRight className="size-3 shrink-0 opacity-70" />
                    ) : null}
                  </Link>
                )
              })}

              {categorized.kvV2.map((m) => (
                <Link
                  key={`browse-${m.mount}`}
                  to="/kv/$mount/browse"
                  params={{ mount: m.mount }}
                  search={{ path: '' }}
                  className={cn(
                    'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                    pathname.startsWith(`/kv/${m.mount}/browse`)
                      ? 'bg-surface-elevated text-fg'
                      : 'text-fg-subtle hover:bg-surface-elevated hover:text-fg-muted',
                    collapsed && 'justify-center px-0',
                  )}
                  title={`KV Tree (${m.mount}/)`}
                >
                  <FolderTree className="size-3.5 shrink-0" />
                  {!collapsed ? (
                    <span className="truncate">
                      KV Browser <span className="font-mono text-[10px]">({m.mount}/)</span>
                    </span>
                  ) : null}
                </Link>
              ))}
            </div>
          </div>

          {/* Non-KV Secrets Engines */}
          {categorized.transit.length > 0 ||
          categorized.pki.length > 0 ||
          categorized.database.length > 0 ? (
            <div className="space-y-1.5">
              {!collapsed ? (
                <div className="px-2">
                  <span className="text-[10px] font-semibold tracking-wider text-fg-subtle uppercase">
                    Secrets Engines
                  </span>
                </div>
              ) : null}
              <div className="space-y-0.5">
                {categorized.transit.map((m) => (
                  <Link
                    key={`transit-${m.mount}`}
                    to="/engines/transit/$mount"
                    params={{ mount: m.mount }}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                      pathname.startsWith(`/engines/transit/${m.mount}`)
                        ? 'bg-accent-soft text-accent'
                        : 'text-fg-muted hover:bg-surface-elevated hover:text-fg',
                      collapsed && 'justify-center px-0',
                    )}
                    title={`Transit (${m.mount}/)`}
                  >
                    <FileCode2 className="size-3.5 shrink-0 text-env-dev" />
                    {!collapsed ? (
                      <span className="truncate">
                        Transit{' '}
                        <span className="font-mono text-[10px] text-fg-subtle">{m.mount}/</span>
                      </span>
                    ) : null}
                  </Link>
                ))}
                {categorized.pki.map((m) => (
                  <Link
                    key={`pki-${m.mount}`}
                    to="/engines/pki/$mount"
                    params={{ mount: m.mount }}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                      pathname.startsWith(`/engines/pki/${m.mount}`)
                        ? 'bg-accent-soft text-accent'
                        : 'text-fg-muted hover:bg-surface-elevated hover:text-fg',
                      collapsed && 'justify-center px-0',
                    )}
                    title={`PKI (${m.mount}/)`}
                  >
                    <Stamp className="size-3.5 shrink-0 text-env-staging" />
                    {!collapsed ? (
                      <span className="truncate">
                        PKI <span className="font-mono text-[10px] text-fg-subtle">{m.mount}/</span>
                      </span>
                    ) : null}
                  </Link>
                ))}
                {categorized.database.map((m) => (
                  <Link
                    key={`db-${m.mount}`}
                    to="/engines/database/$mount"
                    params={{ mount: m.mount }}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                      pathname.startsWith(`/engines/database/${m.mount}`)
                        ? 'bg-accent-soft text-accent'
                        : 'text-fg-muted hover:bg-surface-elevated hover:text-fg',
                      collapsed && 'justify-center px-0',
                    )}
                    title={`Database (${m.mount}/)`}
                  >
                    <Database className="size-3.5 shrink-0 text-accent" />
                    {!collapsed ? (
                      <span className="truncate">
                        Database{' '}
                        <span className="font-mono text-[10px] text-fg-subtle">{m.mount}/</span>
                      </span>
                    ) : null}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {/* Access & Admin */}
          <div className="space-y-1.5">
            {!collapsed ? (
              <div className="px-2">
                <span className="text-[10px] font-semibold tracking-wider text-fg-subtle uppercase">
                  Governance
                </span>
              </div>
            ) : null}
            <SidebarLink
              to="/access"
              active={pathname.startsWith('/access')}
              collapsed={collapsed}
              icon={<ShieldCheck className="size-4 text-accent" />}
              label="Access & Policies"
            />
          </div>
        </div>

        {/* Bottom Utility Dock */}
        <div className="border-t border-hairline p-2.5">
          {!collapsed && tokenInfo ? (
            <div className="mb-2 rounded-xl border border-hairline bg-canvas/70 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[11px] font-medium text-fg">
                  {tokenInfo.display_name || 'token'}
                </span>
                {tokenInfo.policies.includes('root') ? (
                  <Badge variant="danger" className="text-[9px]">
                    root
                  </Badge>
                ) : (
                  <Badge variant="default" className="text-[9px]">
                    {tokenInfo.policies.length} policies
                  </Badge>
                )}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-fg-muted">
                <TokenTtlCountdown />
                {tokenInfo.renewable ? (
                  <button
                    type="button"
                    onClick={() => void renewNow()}
                    disabled={isRenewing}
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-accent hover:bg-accent-soft disabled:opacity-50"
                  >
                    <RefreshCw className={cn('size-2.5', isRenewing && 'animate-spin')} />
                    Renew
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div
            className={cn('flex items-center gap-1', collapsed ? 'flex-col' : 'justify-between')}
          >
            <div className={cn('flex items-center gap-1', collapsed && 'flex-col')}>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={toggleTheme}
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              >
                {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() => setShortcutsOpen(true)}
                title="Keyboard Shortcuts (?)"
              >
                <Keyboard className="size-3.5" />
              </Button>
              <a
                href="/legacy-ui/"
                target="_blank"
                rel="noreferrer"
                title="Open Native OpenBao UI (/legacy-ui)"
                className="inline-flex size-7 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface-elevated hover:text-fg"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </div>
            <Button
              size={collapsed ? 'icon-sm' : 'sm'}
              variant="ghost"
              onClick={handleSignOut}
              title="Sign Out & Clear Memory"
              className="text-fg-muted hover:text-danger"
            >
              <LogOut className="size-3.5" />
              {!collapsed ? <span className="text-xs">Sign Out</span> : null}
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
        {children}
      </main>

      {/* Global Modals */}
      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        appsByMount={appsByMount}
        transitMounts={categorized.transit}
        pkiMounts={categorized.pki}
        dbMounts={categorized.database}
        kvMounts={categorized.kvV2}
        onRenewToken={() => void renewNow()}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      <Dialog open={newAppOpen} onOpenChange={setNewAppOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create KV v2 Application</DialogTitle>
            <DialogDescription>
              Initializes <code className="font-mono">{newAppMount}/&lt;app&gt;/&lt;env&gt;</code>{' '}
              ready for the multi-environment secret matrix.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateApp} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-app-mount">KV v2 Mount</Label>
              <Select
                value={newAppMount}
                onValueChange={(v) => {
                  if (v) setNewAppMount(v)
                }}
              >
                <SelectTrigger id="new-app-mount">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categorized.kvV2.map((m) => (
                    <SelectItem key={m.mount} value={m.mount}>
                      {m.mount}/
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-app-name">Application Name</Label>
              <Input
                id="new-app-name"
                value={newAppName}
                onChange={(e) => setNewAppName(e.target.value)}
                placeholder="billing-worker"
                className="font-mono"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-app-env">Initial Environment</Label>
              <Input
                id="new-app-env"
                value={newAppEnv}
                onChange={(e) => setNewAppEnv(e.target.value)}
                placeholder="development"
                className="font-mono"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewAppOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingApp}>
                {creatingApp ? 'Creating…' : 'Create Application'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function TokenTtlCountdown() {
  const { remainingSeconds } = useTokenLease({ tick: true })
  return (
    <span className="flex items-center gap-1 font-mono tabular-nums">
      <Clock className="size-3 text-fg-subtle" />
      {remainingSeconds !== null ? formatDuration(remainingSeconds) : '∞ TTL'}
    </span>
  )
}

function SidebarLink({
  to,
  active,
  collapsed,
  icon,
  label,
}: {
  to: '/' | '/access'
  active: boolean
  collapsed: boolean
  icon: React.ReactNode
  label: string
}) {
  return (
    <Link
      to={to}
      className={cn(
        'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
        active
          ? 'bg-accent-soft text-accent'
          : 'text-fg-muted hover:bg-surface-elevated hover:text-fg',
        collapsed && 'justify-center px-0',
      )}
      title={label}
    >
      <span className="shrink-0">{icon}</span>
      {!collapsed ? <span className="truncate">{label}</span> : null}
    </Link>
  )
}
