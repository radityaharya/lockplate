import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  ChevronsUpDown,
  ExternalLink,
  Globe,
  Keyboard,
  LogOut,
  Moon,
  PanelLeft,
  RefreshCw,
  Sun,
} from 'lucide-react'
import { toast } from 'sonner'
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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTheme } from '@/components/theme-provider'
import {
  clearAuthSession,
  setAuthNamespace,
  useAuthSession,
  useOpenBaoClient,
} from '@/features/auth/auth-store'
import { baoQueries } from '@/lib/openbao/queries'
import { useRuntimeConfig } from '@/lib/runtime-config'
import type { TokenSelf } from '@/lib/openbao/schemas'
import { cn } from '@/lib/utils'
import { NavButton, TokenTtl } from './sidebar-nav'
import { ShortcutsDialog } from './shortcuts-dialog'

interface SidebarFooterProps {
  narrow: boolean
  collapsed: boolean
  onToggleCollapse: () => void
  shortcutsOpen: boolean
  onShortcutsOpenChange: (open: boolean) => void
  showShortcutsDialog: boolean
  tokenInfo: TokenSelf | undefined
  isRenewing: boolean
  renewNow: () => Promise<void>
}

export function SidebarFooter({
  narrow,
  collapsed,
  onToggleCollapse,
  shortcutsOpen,
  onShortcutsOpenChange,
  showShortcutsDialog,
  tokenInfo,
  isRenewing,
  renewNow,
}: SidebarFooterProps) {
  const session = useAuthSession()
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()
  const healthQuery = useQuery(baoQueries.health(client))
  const { legacyUi } = useRuntimeConfig()

  const [namespaceDialogOpen, setNamespaceDialogOpen] = useState(false)
  const [namespaceDraft, setNamespaceDraft] = useState(session?.namespace ?? '')

  function handleSignOut() {
    queueMicrotask(() => {
      clearAuthSession(queryClient)
      void navigate({ to: '/login', search: {}, replace: true })
    })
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

  return (
    <>
      <div className="border-t border-hairline p-2">
        <div className={cn('mb-1 flex items-center', narrow ? 'flex-col gap-1' : 'gap-0.5')}>
          <NavButton
            icon={<PanelLeft />}
            label={collapsed ? 'Expand' : 'Collapse'}
            narrow={narrow}
            onClick={onToggleCollapse}
            className="hidden md:flex"
          />
          {!narrow ? <div className="flex-1" /> : null}
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => onShortcutsOpenChange(true)}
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
            {legacyUi ? (
              <DropdownMenuItem
                onClick={() => window.open('/legacy-ui/', '_blank', 'noopener,noreferrer')}
              >
                <ExternalLink />
                OpenBao legacy UI
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5 text-xs text-fg-subtle">
              <div className="flex items-center justify-between">
                <span>Lockplate</span>
                <span className="font-mono">v{__APP_VERSION__}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>OpenBao</span>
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
              <p className="mt-1 text-[11px] leading-snug text-fg-subtle/80">
                Independent UI for OpenBao. Not affiliated with or endorsed by the OpenBao project.
              </p>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onClick={handleSignOut}>
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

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

      {showShortcutsDialog ? (
        <ShortcutsDialog open={shortcutsOpen} onOpenChange={onShortcutsOpenChange} />
      ) : null}
    </>
  )
}
