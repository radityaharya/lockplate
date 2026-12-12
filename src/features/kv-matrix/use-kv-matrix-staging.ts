import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { serializeSecrets, type ExportFormat } from '@/lib/env-parser'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import {
  buildEnvSubPath,
  normalizeSecretData,
  setStagedCellValue,
  type EnvCapabilities,
  type SecretMatrixRow,
  type StagedChanges,
} from './matrix-builder'
import { downloadText } from './matrix-table-types'

interface UseKvMatrixStagingOptions {
  mount: string
  app: string
  orderedEnvs: string[]
  secretsByEnv: Record<string, Record<string, string>>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  allRows: SecretMatrixRow[]
  setStaged: Dispatch<SetStateAction<StagedChanges>>
}

/**
 * Staging, invalidation and export actions shared by the matrix workspace and
 * its docked surfaces. Keeps cache refetch rules in one place.
 */
export function useKvMatrixStaging({
  mount,
  app,
  orderedEnvs,
  secretsByEnv,
  capabilitiesByEnv,
  allRows,
  setStaged,
}: UseKvMatrixStagingOptions) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const stageCell = useCallback(
    (env: string, key: string, value: string | null) => {
      setStaged((prev) => setStagedCellValue(prev, env, key, value, secretsByEnv[env]?.[key]))
    },
    [secretsByEnv, setStaged],
  )
  const revertCell = useCallback(
    (env: string, key: string) => {
      setStaged((prev) => {
        const envMap = prev[env]
        if (!envMap || !(key in envMap)) return prev
        const nextMap = { ...envMap }
        delete nextMap[key]
        const next: StagedChanges = { ...prev }
        if (Object.keys(nextMap).length === 0) delete next[env]
        else next[env] = nextMap
        return next
      })
    },
    [setStaged],
  )
  const discardEnv = useCallback(
    (env: string) => {
      setStaged((prev) => {
        if (!(env in prev)) return prev
        const next = { ...prev }
        delete next[env]
        return next
      })
    },
    [setStaged],
  )
  const invalidateEnv = useCallback(
    async (env: string) => {
      const subPath = buildEnvSubPath(app, env)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvSecret(mount, subPath) }),
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) }),
      ])
    },
    [queryClient, mount, app],
  )
  const onEnvCommitted = useCallback(
    async (env: string) => {
      discardEnv(env)
      await invalidateEnv(env)
    },
    [discardEnv, invalidateEnv],
  )
  const reloadLatest = useCallback(
    async (env: string) => {
      const subPath = buildEnvSubPath(app, env)
      try {
        const fresh = await queryClient.fetchQuery({
          ...baoQueries.kvSecret(client, mount, subPath),
          staleTime: 0,
        })
        await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) })
        return { secrets: normalizeSecretData(fresh.data), version: fresh.metadata.version }
      } catch {
        return null
      }
    },
    [client, queryClient, mount, app],
  )
  const refreshAll = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
    await Promise.all(orderedEnvs.map(invalidateEnv))
    toast.success('Refreshed from OpenBao')
  }, [queryClient, mount, app, orderedEnvs, invalidateEnv])

  const exportEnv = useCallback(
    async (
      env: string,
      format: ExportFormat,
      mode: 'copy' | 'download',
      keysFilter?: Set<string>,
    ) => {
      const effective: Record<string, string> = {}
      for (const row of allRows) {
        if (keysFilter && !keysFilter.has(row.key)) continue
        const cell = row.cells[env]
        if (cell?.exists && cell.effectiveValue !== undefined)
          effective[row.key] = cell.effectiveValue
      }
      const serialized = serializeSecrets(effective, format)
      if (mode === 'copy') {
        try {
          await navigator.clipboard.writeText(serialized)
          toast.success(`Copied ${env} as ${format}`)
        } catch {
          toast.error('Clipboard access denied')
        }
      } else {
        const ext = format === 'json' ? 'json' : format === 'shell' ? 'sh' : 'env'
        const mime = format === 'json' ? 'application/json' : 'text/plain'
        downloadText(`${app}-${env}.${ext}`, serialized, mime)
      }
    },
    [allRows, app],
  )

  const deleteKeyAcross = useCallback(
    (row: SecretMatrixRow) => {
      const targets = orderedEnvs.filter(
        (env) => capabilitiesByEnv[env]?.canWrite && row.cells[env]?.exists,
      )
      if (targets.length === 0) {
        toast.info(`No writable environment contains ${row.key}`)
        return
      }
      for (const env of targets) stageCell(env, row.key, null)
      toast.info(`Staged deletion of ${row.key} in ${targets.join(', ')}`)
    },
    [orderedEnvs, capabilitiesByEnv, stageCell],
  )

  return {
    stageCell,
    revertCell,
    discardEnv,
    invalidateEnv,
    onEnvCommitted,
    reloadLatest,
    refreshAll,
    exportEnv,
    deleteKeyAcross,
  }
}
