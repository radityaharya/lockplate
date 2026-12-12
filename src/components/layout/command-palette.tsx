import { useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueries, useQueryClient } from '@tanstack/react-query'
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
import { NewApplicationDialog } from './new-application-dialog'
import { clearAuthSession, useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries, type DiscoveredMount } from '@/lib/openbao/queries'
import { normalizeMountPath } from '@/lib/utils'

export interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  appsByMount: Array<{ mount: string; apps: string[] }>
  sharedByMount?: Array<{ mount: string; bundles: string[] }>
  transitMounts: DiscoveredMount[]
  pkiMounts: DiscoveredMount[]
  dbMounts: DiscoveredMount[]
  kvMounts: DiscoveredMount[]
  onRenewToken: () => void
  onOpenShortcuts: () => void
}

interface SecretIndexItem {
  kind: 'app' | 'shared'
  mount: string
  app: string
  env: string
  path: string
  key: string
}

export function CommandPalette({
  open,
  onOpenChange,
  appsByMount,
  sharedByMount = [],
  transitMounts,
  pkiMounts,
  dbMounts,
  kvMounts,
  onRenewToken,
  onOpenShortcuts,
}: CommandPaletteProps) {
  const navigate = useNavigate()
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const { theme, toggleTheme } = useTheme()

  const [newAppOpen, setNewAppOpen] = useState(false)

  const flatApps = useMemo(() => {
    const items: Array<{ mount: string; app: string }> = []
    for (const group of appsByMount) {
      for (const app of group.apps) {
        items.push({ mount: group.mount, app })
      }
    }
    return items
  }, [appsByMount])

  const flatShared = useMemo(() => {
    const items: Array<{ mount: string; bundle: string }> = []
    for (const group of sharedByMount) {
      for (const bundle of group.bundles) {
        items.push({ mount: group.mount, bundle })
      }
    }
    return items
  }, [sharedByMount])

  const allWorkspaces = useMemo(
    () => [
      ...flatApps.map((a) => ({
        kind: 'app' as const,
        mount: a.mount,
        name: a.app,
        kvPath: a.app,
      })),
      ...flatShared.map((s) => ({
        kind: 'shared' as const,
        mount: s.mount,
        name: s.bundle,
        kvPath: `shared/${s.bundle}`,
      })),
    ],
    [flatApps, flatShared],
  )

  // Secrets are indexed lazily, only while the palette is open. The shell has
  // already cached each mount root; env lists and secret reads populate the
  // query cache, so reopening the palette is instant.
  const envListQueries = useQueries({
    queries: allWorkspaces.map((w) => ({
      ...baoQueries.kvList(client, w.mount, w.kvPath),
      enabled: open,
    })),
  })

  const secretTargets = allWorkspaces.flatMap((w, i) => {
    const envs = (envListQueries[i]?.data ?? []).filter((e) => !e.endsWith('/') && Boolean(e))
    return envs.map((env) => ({
      kind: w.kind,
      mount: w.mount,
      app: w.name,
      env,
      path: `${w.kvPath}/${env}`,
    }))
  })

  const envSecretQueries = useQueries({
    queries: secretTargets.map((t) => ({
      ...baoQueries.kvSecret(client, t.mount, t.path),
      enabled: open,
      retry: false,
    })),
  })

  const secretItems: SecretIndexItem[] = []
  {
    const seen = new Set<string>()
    secretTargets.forEach((t, i) => {
      const data = envSecretQueries[i]?.data?.data
      if (!data) return
      for (const key of Object.keys(data).sort()) {
        const id = `${t.mount}/${t.path}:${key}`
        if (seen.has(id)) continue
        seen.add(id)
        secretItems.push({ ...t, key })
      }
    })
  }

  function runAndClose(fn: () => void) {
    onOpenChange(false)
    fn()
  }

  function openNewApp() {
    runAndClose(() => setNewAppOpen(true))
  }

  function handleSignOut() {
    runAndClose(() => {
      clearAuthSession(queryClient)
      void navigate({ to: '/login', search: {} })
    })
  }

  return (
    <>
      <CommandDialog open={open} onOpenChange={onOpenChange}>
        <CommandInput placeholder="Search applications, secrets, engines, actions…" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>

          {flatApps.length > 0 ? (
            <CommandGroup heading="Applications">
              {flatApps.map(({ mount, app }) => (
                <CommandItem
                  key={`${mount}/${app}`}
                  value={`application app ${app} ${mount}`}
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
                  <span className="truncate font-mono">{app}</span>
                  <span className="shrink-0 font-mono text-xs text-fg-subtle">{mount}/</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}

          {flatShared.length > 0 ? (
            <CommandGroup heading="Shared bundles">
              {flatShared.map(({ mount, bundle }) => (
                <CommandItem
                  key={`${mount}/shared/${bundle}`}
                  value={`shared bundle ${bundle} ${mount}`}
                  onSelect={() =>
                    runAndClose(
                      () =>
                        void navigate({
                          to: '/shared/$mount/$bundle',
                          params: { mount, bundle },
                        }),
                    )
                  }
                >
                  <span className="truncate font-mono">{bundle}</span>
                  <span className="shrink-0 font-mono text-xs text-fg-subtle">{mount}/shared/</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}

          {secretItems.length > 0 ? (
            <CommandGroup heading="Secrets">
              {secretItems.slice(0, 300).map((item) => (
                <CommandItem
                  key={`${item.mount}/${item.path}:${item.key}`}
                  value={`secret key ${item.kind} ${item.key} ${item.app} ${item.env} ${item.mount}`}
                  onSelect={() =>
                    runAndClose(() => {
                      if (item.kind === 'shared') {
                        void navigate({
                          to: '/shared/$mount/$bundle',
                          params: { mount: item.mount, bundle: item.app },
                          search: { q: item.key },
                        })
                      } else {
                        void navigate({
                          to: '/apps/$mount/$app',
                          params: { mount: item.mount, app: item.app },
                          search: { q: item.key },
                        })
                      }
                    })
                  }
                >
                  <span className="truncate font-mono">{item.key}</span>
                  <span className="max-w-48 shrink-0 truncate text-xs text-fg-subtle">
                    {item.kind === 'shared' ? `shared/${item.app}` : item.app} · {item.env}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}

          {transitMounts.length + pkiMounts.length + dbMounts.length > 0 ? (
            <>
              <CommandSeparator />
              <CommandGroup heading="Engines">
                {transitMounts.map((m) => (
                  <CommandItem
                    key={`transit-${m.mount}`}
                    value={`transit encrypt decrypt sign ${m.mount}`}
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
                    <span className="truncate">
                      <span className="font-mono">{m.mount}/</span>{' '}
                      <span className="text-fg-muted">Transit</span>
                    </span>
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
                    <span className="truncate">
                      <span className="font-mono">{m.mount}/</span>{' '}
                      <span className="text-fg-muted">PKI</span>
                    </span>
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
                    <span className="truncate">
                      <span className="font-mono">{m.mount}/</span>{' '}
                      <span className="text-fg-muted">Database</span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          ) : null}

          <CommandSeparator />
          <CommandGroup heading="Actions">
            <CommandItem value="new application create app" onSelect={openNewApp}>
              <span>New application</span>
            </CommandItem>
            <CommandItem
              value="home dashboard overview"
              onSelect={() => runAndClose(() => void navigate({ to: '/' }))}
            >
              <span>Home</span>
            </CommandItem>
            {kvMounts.map((m) => (
              <CommandItem
                key={`browse-${m.mount}`}
                value={`browse kv tree secrets ${m.mount}`}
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
                <span>{kvMounts.length > 1 ? `Browse ${m.mount}/` : 'Browse KV'}</span>
                {kvMounts.length > 1 ? (
                  <span className="shrink-0 font-mono text-xs text-fg-subtle">{m.mount}/</span>
                ) : null}
              </CommandItem>
            ))}
            <CommandItem
              value="access control policies capabilities token"
              onSelect={() =>
                runAndClose(() => void navigate({ to: '/access', search: { tab: 'capabilities' } }))
              }
            >
              <span>Access control</span>
            </CommandItem>
            <CommandItem
              value="renew token lease refresh"
              onSelect={() => runAndClose(onRenewToken)}
            >
              <span>Renew token</span>
            </CommandItem>
            <CommandItem value="toggle theme dark light" onSelect={() => runAndClose(toggleTheme)}>
              <span>Switch to {theme === 'dark' ? 'light' : 'dark'} theme</span>
            </CommandItem>
            <CommandItem
              value="keyboard shortcuts help"
              onSelect={() => runAndClose(onOpenShortcuts)}
            >
              <span>Keyboard shortcuts</span>
              <Kbd>?</Kbd>
            </CommandItem>
            <CommandItem value="sign out log out" onSelect={handleSignOut}>
              <span>Sign out</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>

      <NewApplicationDialog
        open={newAppOpen}
        onOpenChange={setNewAppOpen}
        mounts={kvMounts.map((m) => normalizeMountPath(m.mount))}
        defaultMount={normalizeMountPath(kvMounts[0]?.mount ?? 'secret')}
        existingApps={(m) => appsByMount.find((g) => normalizeMountPath(g.mount) === m)?.apps ?? []}
      />
    </>
  )
}
