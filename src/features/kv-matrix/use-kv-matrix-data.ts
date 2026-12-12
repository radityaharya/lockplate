import { useCallback, useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { parseCustomMetadata } from '@/lib/openbao/metadata'
import { baoQueries } from '@/lib/openbao/queries'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { sortEnvironmentNames } from '@/lib/utils'
import {
  buildEnvCapabilityPaths,
  buildEnvSubPath,
  buildMatrixRows,
  extractAppMetadata,
  normalizeSecretData,
  parseEnvCapabilities,
  type EnvCapabilities,
  type SharedCellEntry,
  type StagedChanges,
} from './matrix-builder'
import { readEnvOrder } from './metadata-panel'

interface UseKvMatrixDataOptions {
  mount: string
  app: string
  staged: StagedChanges
  isSharedWorkspace: boolean
}

/**
 * Fetches every environment of an app (plus any linked shared bundles) and
 * derives the row model consumed by the matrix workspace. Keeps the workspace
 * component focused on interaction state and layout.
 */
export function useKvMatrixData({ mount, app, staged, isSharedWorkspace }: UseKvMatrixDataOptions) {
  const client = useOpenBaoClient()

  // -------------------------------------------------------------- data
  const envListQuery = useQuery(baoQueries.kvList(client, mount, app))
  const environments = useMemo(() => {
    const raw = envListQuery.data ?? []
    const cleaned = raw.map((i) => i.replace(/\/+$/, '')).filter(Boolean)
    return sortEnvironmentNames([...new Set(cleaned)])
  }, [envListQuery.data])

  const secretCombine = useCallback(
    (results: Array<{ data?: unknown; isPending: boolean; isFetching: boolean }>) => ({
      pending: results.some((r) => r.isPending),
      fetching: results.some((r) => r.isFetching),
      data: results.map((r) => r.data),
    }),
    [],
  )
  const secretsCombined = useQueries({
    queries: environments.map((env) => ({
      ...baoQueries.kvSecret(client, mount, buildEnvSubPath(app, env)),
      retry: (count: number, error: Error) =>
        error instanceof OpenBaoError && (error.isNotFound || error.isPermissionDenied)
          ? false
          : count < 1,
    })),
    combine: secretCombine,
  })
  const metadataCombined = useQueries({
    queries: environments.map((env) =>
      baoQueries.kvMetadata(client, mount, buildEnvSubPath(app, env)),
    ),
    combine: secretCombine,
  })

  const capabilityPaths = useMemo(() => {
    const paths: string[] = []
    for (const env of environments) {
      const { dataPath, metadataPath } = buildEnvCapabilityPaths(mount, app, env)
      paths.push(dataPath, metadataPath)
    }
    return paths
  }, [environments, mount, app])
  const capabilitiesQuery = useQuery(baoQueries.capabilities(client, capabilityPaths))

  // Capability lookup must gate the lists too: secrets/metadata can resolve
  // first, and until sys/capabilities-self lands every cell falls back to
  // canRead=false ("No read access") even for a root token. Guarded by
  // capabilityPaths.length because a disabled query stays pending forever.
  const capabilitiesPending = capabilityPaths.length > 0 && capabilitiesQuery.isPending
  const isPending =
    envListQuery.isPending ||
    secretsCombined.pending ||
    metadataCombined.pending ||
    capabilitiesPending

  const { secretsByEnv, versionsByEnv, metadataByEnv, capabilitiesByEnv } = useMemo(() => {
    const secrets: Record<string, Record<string, string>> = {}
    const versions: Record<string, number> = {}
    const meta: Record<string, KvMetadata | null | undefined> = {}
    const caps: Record<string, EnvCapabilities> = {}
    environments.forEach((env, i) => {
      const s = secretsCombined.data[i] as
        { data?: Record<string, unknown>; metadata?: { version: number } } | undefined
      secrets[env] = normalizeSecretData(s?.data)
      meta[env] = metadataCombined.data[i] as KvMetadata | null | undefined
      versions[env] = s?.metadata?.version ?? meta[env]?.current_version ?? 0
      const parsedCaps = parseEnvCapabilities(capabilitiesQuery.data, mount, app, env)
      // If the capabilities call failed but the secret read succeeded, the
      // token demonstrably can read this env — don't claim otherwise.
      if (capabilitiesQuery.data === undefined && s !== undefined) parsedCaps.canRead = true
      caps[env] = parsedCaps
    })
    return {
      secretsByEnv: secrets,
      versionsByEnv: versions,
      metadataByEnv: meta,
      capabilitiesByEnv: caps,
    }
  }, [
    environments,
    secretsCombined.data,
    metadataCombined.data,
    capabilitiesQuery.data,
    mount,
    app,
  ])

  const orderedEnvs = useMemo(
    () => readEnvOrder(environments, metadataByEnv),
    [environments, metadataByEnv],
  )

  const appMetadata = useMemo(
    () => extractAppMetadata(orderedEnvs, metadataByEnv),
    [orderedEnvs, metadataByEnv],
  )
  const linkedSharedBundles = useMemo(
    () => (isSharedWorkspace ? [] : (appMetadata.shared ?? [])),
    [isSharedWorkspace, appMetadata.shared],
  )

  const sharedFetchTargets = useMemo(() => {
    const out: Array<{ bundle: string; env: string; path: string }> = []
    for (const bundle of linkedSharedBundles) {
      for (const env of orderedEnvs) {
        out.push({ bundle, env, path: buildEnvSubPath(`shared/${bundle}`, env) })
      }
    }
    return out
  }, [linkedSharedBundles, orderedEnvs])

  const sharedSecretsCombined = useQueries({
    queries: sharedFetchTargets.map((t) => ({
      ...baoQueries.kvSecret(client, mount, t.path),
      retry: false,
    })),
    combine: secretCombine,
  })

  const sharedMetaCombined = useQueries({
    queries: sharedFetchTargets.map((t) => ({
      ...baoQueries.kvMetadata(client, mount, t.path),
      retry: false,
    })),
    combine: secretCombine,
  })

  const { sharedByEnv, sharedSecretsByBundle, mergedSharedFlatByEnv } = useMemo(() => {
    const byEnv: Record<string, Record<string, SharedCellEntry>> = {}
    const byBundle: Record<string, Record<string, Record<string, string>>> = {}
    const flatByEnv: Record<string, Record<string, string>> = {}

    sharedFetchTargets.forEach((t, idx) => {
      const s = sharedSecretsCombined.data[idx] as { data?: Record<string, unknown> } | undefined
      const m = sharedMetaCombined.data[idx] as KvMetadata | null | undefined
      const normalized = normalizeSecretData(s?.data)
      const parsedMeta = parseCustomMetadata(m?.custom_metadata)

      byBundle[t.bundle] ??= {}
      byBundle[t.bundle]![t.env] = normalized

      byEnv[t.env] ??= {}
      flatByEnv[t.env] ??= {}
      for (const [k, val] of Object.entries(normalized)) {
        byEnv[t.env]![k] = {
          bundle: t.bundle,
          value: val,
          description: parsedMeta.keys[k]?.description,
        }
        flatByEnv[t.env]![k] = val
      }
    })

    return {
      sharedByEnv: byEnv,
      sharedSecretsByBundle: byBundle,
      mergedSharedFlatByEnv: flatByEnv,
    }
  }, [sharedFetchTargets, sharedSecretsCombined.data, sharedMetaCombined.data])

  const allRows = useMemo(
    () =>
      buildMatrixRows({
        environments: orderedEnvs,
        secretsByEnv,
        versionsByEnv,
        metadataByEnv,
        staged,
        sharedByEnv,
      }),
    [orderedEnvs, secretsByEnv, versionsByEnv, metadataByEnv, staged, sharedByEnv],
  )

  return {
    envListQuery,
    orderedEnvs,
    secretsByEnv,
    versionsByEnv,
    metadataByEnv,
    capabilitiesByEnv,
    isPending,
    allRows,
    appMetadata,
    linkedSharedBundles,
    sharedSecretsByBundle,
    mergedSharedFlatByEnv,
    secretsFetching: secretsCombined.fetching,
    metadataFetching: metadataCombined.fetching,
  }
}
