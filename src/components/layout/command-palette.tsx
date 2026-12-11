import { useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  Database,
  FileCode2,
  FolderTree,
  KeyRound,
  LayoutDashboard,
  Moon,
  RefreshCw,
  ShieldCheck,
  Stamp,
  Sun,
} from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Kbd } from '@/components/ui/kbd'
import { useTheme } from '@/components/theme-provider'
import type { DiscoveredMount } from '@/lib/openbao/queries'

export interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  appsByMount: Array<{ mount: string; apps: string[] }>
  transitMounts: DiscoveredMount[]
  pkiMounts: DiscoveredMount[]
  dbMounts: DiscoveredMount[]
  kvMounts: DiscoveredMount[]
  onRenewToken: () => void
  onOpenShortcuts: () => void
}

export function CommandPalette({
  open,
  onOpenChange,
  appsByMount,
  transitMounts,
  pkiMounts,
  dbMounts,
  kvMounts,
  onRenewToken,
  onOpenShortcuts,
}: CommandPaletteProps) {
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()

  const flatApps = useMemo(() => {
    const items: Array<{ mount: string; app: string }> = []
    for (const group of appsByMount) {
      for (const app of group.apps) {
        items.push({ mount: group.mount, app })
      }
    }
    return items
  }, [appsByMount])

  function runAndClose(fn: () => void) {
    onOpenChange(false)
    fn()
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Jump to app, engine, capabilities, or action..." />
      <CommandList>
        <CommandEmpty>No matching application, engine, or command.</CommandEmpty>

        {flatApps.length > 0 ? (
          <CommandGroup heading="Applications (Multi-Env Matrix)">
            {flatApps.map(({ mount, app }) => (
              <CommandItem
                key={`${mount}/${app}`}
                value={`app ${app} ${mount}`}
                onSelect={() =>
                  runAndClose(
                    () =>
                      void navigate({
                        to: '/apps/$mount/$app',
                        params: { mount, app },
                      }),
                  )
                }
              >
                <div className="flex items-center gap-2.5">
                  <KeyRound className="size-3.5 text-accent" />
                  <span className="font-medium">{app}</span>
                  <span className="font-mono text-[10px] text-fg-subtle">{mount}/</span>
                </div>
                <span className="text-[10px] text-fg-muted">Matrix</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}

        <CommandGroup heading="Navigation">
          <CommandItem
            value="dashboard overview home"
            onSelect={() => runAndClose(() => void navigate({ to: '/' }))}
          >
            <div className="flex items-center gap-2.5">
              <LayoutDashboard className="size-3.5 text-fg-muted" />
              <span>Control Plane Overview</span>
            </div>
          </CommandItem>
          {kvMounts.map((m) => (
            <CommandItem
              key={`browse-${m.mount}`}
              value={`kv browser tree ${m.mount}`}
              onSelect={() =>
                runAndClose(
                  () =>
                    void navigate({
                      to: '/kv/$mount/browse',
                      params: { mount: m.mount },
                      search: { path: '' },
                    }),
                )
              }
            >
              <div className="flex items-center gap-2.5">
                <FolderTree className="size-3.5 text-info" />
                <span>KV Tree Browser ({m.mount}/)</span>
              </div>
            </CommandItem>
          ))}
          <CommandItem
            value="access capabilities policies token rbac"
            onSelect={() =>
              runAndClose(() => void navigate({ to: '/access', search: { tab: 'capabilities' } }))
            }
          >
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="size-3.5 text-accent" />
              <span>Capabilities Tester & RBAC Policies</span>
            </div>
          </CommandItem>
        </CommandGroup>

        {transitMounts.length > 0 || pkiMounts.length > 0 || dbMounts.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Secrets Engines">
              {transitMounts.map((m) => (
                <CommandItem
                  key={`transit-${m.mount}`}
                  value={`transit crypto encrypt ${m.mount}`}
                  onSelect={() =>
                    runAndClose(
                      () =>
                        void navigate({
                          to: '/engines/transit/$mount',
                          params: { mount: m.mount },
                        }),
                    )
                  }
                >
                  <div className="flex items-center gap-2.5">
                    <FileCode2 className="size-3.5 text-env-dev" />
                    <span>Transit Crypto ({m.mount}/)</span>
                  </div>
                </CommandItem>
              ))}
              {pkiMounts.map((m) => (
                <CommandItem
                  key={`pki-${m.mount}`}
                  value={`pki certificates tls ${m.mount}`}
                  onSelect={() =>
                    runAndClose(
                      () =>
                        void navigate({
                          to: '/engines/pki/$mount',
                          params: { mount: m.mount },
                        }),
                    )
                  }
                >
                  <div className="flex items-center gap-2.5">
                    <Stamp className="size-3.5 text-env-staging" />
                    <span>PKI Certificates ({m.mount}/)</span>
                  </div>
                </CommandItem>
              ))}
              {dbMounts.map((m) => (
                <CommandItem
                  key={`db-${m.mount}`}
                  value={`database dynamic credentials postgres ${m.mount}`}
                  onSelect={() =>
                    runAndClose(
                      () =>
                        void navigate({
                          to: '/engines/database/$mount',
                          params: { mount: m.mount },
                        }),
                    )
                  }
                >
                  <div className="flex items-center gap-2.5">
                    <Database className="size-3.5 text-accent" />
                    <span>Database Dynamic Creds ({m.mount}/)</span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}

        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem value="renew token lease refresh" onSelect={() => runAndClose(onRenewToken)}>
            <div className="flex items-center gap-2.5">
              <RefreshCw className="size-3.5 text-fg-muted" />
              <span>Renew Active Token Lease</span>
            </div>
          </CommandItem>
          <CommandItem value="toggle theme dark light" onSelect={() => runAndClose(toggleTheme)}>
            <div className="flex items-center gap-2.5">
              {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
              <span>Switch to {theme === 'dark' ? 'Light' : 'Dark'} Theme</span>
            </div>
          </CommandItem>
          <CommandItem
            value="keyboard shortcuts help"
            onSelect={() => runAndClose(onOpenShortcuts)}
          >
            <div className="flex items-center gap-2.5">
              <span>Keyboard Shortcuts</span>
            </div>
            <Kbd>?</Kbd>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
