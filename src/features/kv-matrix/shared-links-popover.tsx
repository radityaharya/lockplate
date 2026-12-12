import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, CopyCheck, Layers, Link2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { parseCustomMetadata, type AppUiMetadata } from '@/lib/openbao/metadata'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { cn } from '@/lib/utils'
import {
  buildEnvSubPath,
  normalizeSecretData,
  type EnvCapabilities,
  type StagedChanges,
} from './matrix-builder'
import { saveAppUiMetadata } from './metadata-panel'

export interface SharedLinksPopoverProps {
  mount: string
  app: string
  environments: readonly string[]
  appMetadata: AppUiMetadata
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  sharedSecretsByBundle: Record<string, Record<string, Record<string, string>>>
  onStageSyncCopy: (incoming: StagedChanges, bundle: string) => void
  onInvalidateEnv: (env: string) => Promise<void>
}

export function SharedLinksPopover({
  mount,
  app,
  environments,
  appMetadata,
  metadataByEnv,
  capabilitiesByEnv,
  sharedSecretsByBundle,
  onStageSyncCopy,
  onInvalidateEnv,
}: SharedLinksPopoverProps) {
  const client = useOpenBaoClient()
  const [saving, setSaving] = useState(false)

  const sharedListQuery = useQuery(baoQueries.kvList(client, mount, 'shared'))
  const availableBundles = useMemo(
    () =>
      (sharedListQuery.data ?? [])
        .filter((k) => k.endsWith('/'))
        .map((k) => k.slice(0, -1))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
    [sharedListQuery.data],
  )

  const linked = useMemo(() => new Set(appMetadata.shared ?? []), [appMetadata.shared])
  const canWriteMeta = environments.some((e) => capabilitiesByEnv[e]?.canWriteMeta)

  async function toggleBundle(bundle: string, nextChecked: boolean) {
    if (!canWriteMeta) {
      toast.error('You need metadata write access to link shared bundles.')
      return
    }
    const nextShared = nextChecked
      ? [...new Set([...(appMetadata.shared ?? []), bundle])]
      : (appMetadata.shared ?? []).filter((b) => b !== bundle)

    setSaving(true)
    try {
      const count = await saveAppUiMetadata(
        {
          client,
          mount,
          app,
          environments,
          metadataByEnv,
          capabilitiesByEnv,
          invalidate: onInvalidateEnv,
        },
        {
          owner: appMetadata.owner,
          description: appMetadata.description,
          tags: appMetadata.tags,
          shared: nextShared,
        },
      )
      toast.success(
        count > 0
          ? nextChecked
            ? `Linked shared/${bundle}`
            : `Unlinked shared/${bundle}`
          : 'No writable environment metadata',
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update shared links')
    } finally {
      setSaving(false)
    }
  }

  function handleSyncCopies(bundle: string) {
    const byEnv = sharedSecretsByBundle[bundle] ?? {}
    const staged: StagedChanges = {}
    let totalKeys = 0
    for (const env of environments) {
      if (!capabilitiesByEnv[env]?.canWrite) continue
      const envEntries = byEnv[env]
      if (!envEntries) continue
      const entries = Object.entries(envEntries)
      if (entries.length === 0) continue
      staged[env] = {}
      for (const [k, v] of entries) {
        staged[env][k] = v
        totalKeys += 1
      }
    }
    if (totalKeys === 0) {
      toast.info(`No writable matching environments found for shared/${bundle}`)
      return
    }
    onStageSyncCopy(staged, bundle)
  }

  return (
    <div className="w-[min(92vw,380px)] space-y-3">
      <div>
        <p className="text-sm font-medium text-fg">Linked shared bundles</p>
        <p className="mt-0.5 text-xs text-fg-muted">
          Inherit keys from <code className="font-mono text-fg">{mount}/shared/</code> virtually.
          Local edits create app-only overrides.
        </p>
      </div>

      {sharedListQuery.isPending ? (
        <p className="py-4 text-xs text-fg-muted">Loading shared bundles…</p>
      ) : availableBundles.length === 0 ? (
        <div className="rounded-md border border-hairline bg-surface px-3 py-4 text-xs text-fg-muted">
          No shared bundles yet under <code className="font-mono text-fg">{mount}/shared/</code>.
          Create one from the sidebar under <span className="text-fg">Shared</span>.
        </div>
      ) : (
        <ul className="max-h-64 divide-y divide-hairline overflow-y-auto rounded-md border border-hairline bg-surface">
          {availableBundles.map((bundle) => {
            const isLinked = linked.has(bundle)
            const bundleEnvMap = sharedSecretsByBundle[bundle] ?? {}
            const uniqueKeys = new Set<string>()
            for (const envSecrets of Object.values(bundleEnvMap)) {
              for (const k of Object.keys(envSecrets)) uniqueKeys.add(k)
            }
            return (
              <li key={bundle} className="flex items-center gap-2.5 px-3 py-2">
                <Checkbox
                  checked={isLinked}
                  disabled={saving || !canWriteMeta}
                  onCheckedChange={(checked) => void toggleBundle(bundle, Boolean(checked))}
                  aria-label={`Link shared/${bundle}`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Link
                      to="/shared/$mount/$bundle"
                      params={{ mount, bundle }}
                      className="inline-flex items-center gap-1 truncate font-mono text-sm text-fg hover:text-accent"
                    >
                      {bundle}
                      <ArrowUpRight className="size-3 text-fg-subtle" />
                    </Link>
                  </div>
                  <p className="text-2xs text-fg-subtle">
                    {isLinked && uniqueKeys.size > 0
                      ? `${uniqueKeys.size} ${uniqueKeys.size === 1 ? 'key' : 'keys'} inherited`
                      : `shared/${bundle}`}
                  </p>
                </div>
                {isLinked ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => handleSyncCopies(bundle)}
                    title="Stage materialized copies into this app's paths for single-path consumers"
                  >
                    <CopyCheck /> Sync copy
                  </Button>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export interface SharedConsumersStripProps {
  mount: string
  bundle: string
  environments: readonly string[]
  bundleSecretsByEnv: Record<string, Record<string, string>>
}

/**
 * Shown at the top of a Shared bundle workspace (`/shared/$mount/$bundle`):
 * lists every application on the same mount linking this bundle via `ui.shared`,
 * and flags any app carrying stale materialized copies with a 1-click Propagate action.
 */
export function SharedConsumersStrip({
  mount,
  bundle,
  environments,
  bundleSecretsByEnv,
}: SharedConsumersStripProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [propagating, setPropagating] = useState(false)

  const rootListQuery = useQuery(baoQueries.kvList(client, mount, ''))
  const appNames = useMemo(
    () =>
      (rootListQuery.data ?? [])
        .filter((k) => k.endsWith('/'))
        .map((k) => k.slice(0, -1))
        .filter((k) => k !== 'shared')
        .sort((a, b) => a.localeCompare(b)),
    [rootListQuery.data],
  )

  const appEnvLists = useQueries({
    queries: appNames.map((name) => baoQueries.kvList(client, mount, name)),
  })

  const metaTargets = useMemo(() => {
    const out: Array<{ app: string; env: string; path: string }> = []
    appNames.forEach((name, idx) => {
      const envs = (appEnvLists[idx]?.data ?? []).filter((e) => !e.endsWith('/') && Boolean(e))
      for (const env of envs) {
        out.push({ app: name, env, path: buildEnvSubPath(name, env) })
      }
    })
    return out
  }, [appNames, appEnvLists])

  const metaQueries = useQueries({
    queries: metaTargets.map((t) => ({
      ...baoQueries.kvMetadata(client, mount, t.path),
      retry: false,
    })),
  })

  const consumerApps = useMemo(() => {
    const linkedApps = new Map<string, Set<string>>()
    metaTargets.forEach((t, idx) => {
      const parsed = parseCustomMetadata(metaQueries[idx]?.data?.custom_metadata)
      if (parsed.app.shared?.includes(bundle)) {
        const set = linkedApps.get(t.app) ?? new Set<string>()
        set.add(t.env)
        linkedApps.set(t.app, set)
      }
    })
    return [...linkedApps.entries()]
      .map(([appName, envSet]) => ({ app: appName, envs: [...envSet] }))
      .sort((a, b) => a.app.localeCompare(b.app))
  }, [metaTargets, metaQueries, bundle])

  const consumerSecretTargets = useMemo(
    () =>
      consumerApps.flatMap((c) =>
        c.envs
          .filter((env) => environments.includes(env))
          .map((env) => ({ app: c.app, env, path: buildEnvSubPath(c.app, env) })),
      ),
    [consumerApps, environments],
  )

  const consumerSecretQueries = useQueries({
    queries: consumerSecretTargets.map((t) => ({
      ...baoQueries.kvSecret(client, mount, t.path),
      retry: false,
    })),
  })

  // Detect apps that have local copies of shared keys whose values differ from the bundle.
  const staleCopies = useMemo(() => {
    const stale: Array<{
      app: string
      env: string
      path: string
      version: number
      baseSecrets: Record<string, string>
      updates: Record<string, string>
    }> = []

    consumerSecretTargets.forEach((t, idx) => {
      const secretData = consumerSecretQueries[idx]?.data
      if (!secretData) return
      const local = normalizeSecretData(secretData.data)
      const shared = bundleSecretsByEnv[t.env] ?? {}
      const updates: Record<string, string> = {}
      for (const [k, sharedVal] of Object.entries(shared)) {
        if (k in local && local[k] !== sharedVal) {
          updates[k] = sharedVal
        }
      }
      if (Object.keys(updates).length > 0) {
        stale.push({
          app: t.app,
          env: t.env,
          path: t.path,
          version: secretData.metadata.version,
          baseSecrets: local,
          updates,
        })
      }
    })
    return stale
  }, [consumerSecretTargets, consumerSecretQueries, bundleSecretsByEnv])

  async function propagateAll() {
    if (staleCopies.length === 0) return
    setPropagating(true)
    let ok = 0
    try {
      for (const target of staleCopies) {
        await client.writeKvSecret({
          mount,
          path: target.path,
          data: { ...target.baseSecrets, ...target.updates },
          cas: target.version,
        })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvSecret(mount, target.path) }),
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, target.path) }),
        ])
        ok += 1
      }
      toast.success(`Propagated shared/${bundle} to ${ok} environment${ok === 1 ? '' : 's'}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Propagation failed')
    } finally {
      setPropagating(false)
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-hairline bg-surface px-3.5 py-2.5 text-xs">
      <span className="inline-flex items-center gap-1.5 font-medium text-fg-muted">
        <Layers className="size-3.5 text-fg-subtle" />
        Consumers
      </span>

      {consumerApps.length === 0 ? (
        <span className="text-fg-subtle">
          No applications linked yet — open any app and click{' '}
          <span className="text-fg">Shared</span> to inherit this bundle.
        </span>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {consumerApps.map((c) => (
            <Link
              key={c.app}
              to="/apps/$mount/$app"
              params={{ mount, app: c.app }}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border border-hairline bg-surface-elevated px-2 py-0.5 font-mono text-xs text-fg transition-colors hover:border-hairline-strong hover:text-accent',
              )}
            >
              <Link2 className="size-3 text-fg-subtle" />
              {c.app}
            </Link>
          ))}
        </div>
      )}

      {staleCopies.length > 0 ? (
        <div className="ml-auto flex items-center gap-2">
          <span className="text-warning">
            {staleCopies.length} local override/copy{' '}
            {staleCopies.length === 1 ? 'differs' : 'differ'}
          </span>
          <Button
            variant="secondary"
            size="xs"
            disabled={propagating}
            onClick={() => void propagateAll()}
          >
            <CopyCheck /> {propagating ? 'Syncing…' : 'Sync copies'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
