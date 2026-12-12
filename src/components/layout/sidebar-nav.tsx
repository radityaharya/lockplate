import { Link } from '@tanstack/react-router'
import {
  ChevronDown,
  Database,
  FileLock2,
  FolderTree,
  House,
  Layers,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Stamp,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useTokenLease } from '@/features/auth/auth-store'
import type { DiscoveredMount } from '@/lib/openbao/queries'
import { cn, formatDuration } from '@/lib/utils'

export function TokenTtl() {
  const { remainingSeconds } = useTokenLease({ tick: true })
  return (
    <span className="font-mono tabular-nums">
      {remainingSeconds !== null ? formatDuration(remainingSeconds) : 'no expiry'}
    </span>
  )
}

export function GroupLabel({ children }: { children: React.ReactNode }) {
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

export function NavLink({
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

export function NavButton({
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

interface SidebarMounts {
  kvV2: DiscoveredMount[]
  transit: DiscoveredMount[]
  pki: DiscoveredMount[]
  database: DiscoveredMount[]
}

interface SidebarNavProps {
  narrow: boolean
  pathname: string
  mounts: SidebarMounts
  activeKvMount: string
  appsLoading: boolean
  activeMountApps: string[]
  activeMountShared: string[]
  appsOpen: boolean
  sharedOpen: boolean
  onToggleApps: () => void
  onToggleShared: () => void
  onSelectMount: (mount: string) => void
  onOpenCommand: () => void
  onNewApp: () => void
  onNewShared: () => void
  onExpand: () => void
}

export function SidebarNav({
  narrow,
  pathname,
  mounts,
  activeKvMount,
  appsLoading,
  activeMountApps,
  activeMountShared,
  appsOpen,
  sharedOpen,
  onToggleApps,
  onToggleShared,
  onSelectMount,
  onOpenCommand,
  onNewApp,
  onNewShared,
  onExpand,
}: SidebarNavProps) {
  return (
    <nav className="flex-1 overflow-y-auto px-2 pb-4" aria-label="Main">
      <div className="flex flex-col gap-px">
        {narrow ? (
          <NavButton icon={<Search />} label="Search" narrow onClick={onOpenCommand} />
        ) : null}
        <NavLink to="/" icon={<House />} label="Home" active={pathname === '/'} narrow={narrow} />

        {/* Applications tree */}
        <div className="mt-px">
          {narrow ? (
            <NavButton icon={<FileLock2 />} label="Applications" narrow onClick={onExpand} />
          ) : (
            <div className="group/apps flex h-8 items-center rounded-md pr-1 hover:bg-surface-hover">
              <button
                type="button"
                onClick={onToggleApps}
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
                onClick={onNewApp}
                aria-label="New application"
                title="New application"
              >
                <Plus />
              </Button>
            </div>
          )}

          {!narrow && appsOpen ? (
            <div className="mt-px ml-4 flex flex-col gap-px border-l border-hairline pl-2">
              {mounts.kvV2.length > 1 ? (
                <Select
                  value={activeKvMount}
                  onValueChange={(val) => {
                    if (val) onSelectMount(val)
                  }}
                >
                  <SelectTrigger
                    aria-label="KV mount"
                    className="h-7 border-transparent bg-transparent px-2 font-mono text-xs text-fg-subtle hover:border-transparent hover:bg-surface-hover"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {mounts.kvV2.map((m) => (
                      <SelectItem key={m.mount} value={m.mount}>
                        <span className="font-mono">{m.mount}/</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}

              {appsLoading ? (
                <div className="flex flex-col gap-2.5 px-2 py-2" aria-label="Loading applications">
                  {[70, 55, 80, 62].map((w) => (
                    <Skeleton key={w} className="h-3" style={{ width: `${w}%` }} />
                  ))}
                </div>
              ) : activeMountApps.length === 0 ? (
                <button
                  type="button"
                  onClick={onNewApp}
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
            <NavButton icon={<Layers />} label="Shared" narrow onClick={onExpand} />
          ) : (
            <div className="group/shared flex h-8 items-center rounded-md pr-1 hover:bg-surface-hover">
              <button
                type="button"
                onClick={onToggleShared}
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
                onClick={onNewShared}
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
                  onClick={onNewShared}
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

        {mounts.kvV2.map((m) => (
          <NavLink
            key={`browse-${m.mount}`}
            to="/kv/$mount/browse"
            params={{ mount: m.mount }}
            search={{ path: '' }}
            icon={<FolderTree />}
            label={mounts.kvV2.length > 1 ? `Browse ${m.mount}/` : 'Browse KV'}
            active={pathname.startsWith(`/kv/${m.mount}/browse`)}
            narrow={narrow}
          />
        ))}
      </div>

      {mounts.transit.length + mounts.pki.length + mounts.database.length > 0 ? (
        <div className="mt-5 flex flex-col gap-px">
          {!narrow ? (
            <GroupLabel>Engines</GroupLabel>
          ) : (
            <div className="mx-2 mb-2 h-px bg-hairline" />
          )}
          {mounts.transit.map((m) => (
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
          {mounts.pki.map((m) => (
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
          {mounts.database.map((m) => (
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
  )
}
