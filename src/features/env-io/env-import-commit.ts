import { useState } from 'react'
import { toast } from 'sonner'
import type { QueryClient } from '@tanstack/react-query'
import type { EnvParseResult } from '@/lib/env-parser'
import { detectAndParseSecrets, expandEnvReferences } from '@/lib/env-parser'
import { OpenBaoError } from '@/lib/openbao/client'
import type { OpenBaoClient } from '@/lib/openbao/client'
import { baoQueryKeys } from '@/lib/openbao/queries'
import type { ImportMode } from './env-import-input'

/** Active entries plus any commented-out entries the user opted in to (active keys win). */
export function withIncludedCommented(
  result: EnvParseResult,
  included: Set<string>,
): Record<string, string> {
  if (!result.commented || included.size === 0) return result.entries
  const merged = { ...result.entries }
  for (const c of result.commented) {
    if (included.has(c.key) && !(c.key in merged)) merged[c.key] = c.value
  }
  return merged
}

export function isProductionEnv(env: string): boolean {
  const lower = env.trim().toLowerCase()
  return lower === 'production' || lower === 'prod'
}

export interface EnvImportCommitParams {
  client: OpenBaoClient
  queryClient: QueryClient
  cleanMount: string
  app: string
  targetEnv: string
  targetCanWrite: boolean
  targetCanRead: boolean
  targetVersion: number
  rawInput: string
  mode: ImportMode
  includedCommented: Set<string>
  expandRefs: boolean
  currentSecrets: Record<string, string>
  excludedKeys: Set<string>
  setCasConflict: (value: string | null) => void
  setProdConfirmOpen: (open: boolean) => void
  onClose: () => void
}

export function useEnvImportCommit({
  client,
  queryClient,
  cleanMount,
  app,
  targetEnv,
  targetCanWrite,
  targetCanRead,
  targetVersion,
  rawInput,
  mode,
  includedCommented,
  expandRefs,
  currentSecrets,
  excludedKeys,
  setCasConflict,
  setProdConfirmOpen,
  onClose,
}: EnvImportCommitParams) {
  const [refreshingConflict, setRefreshingConflict] = useState(false)

  async function executeImport() {
    if (!targetEnv || !targetCanWrite) {
      toast.error(`You do not have write permission on "${targetEnv || 'target'}"`)
      return
    }
    const freshParsed = detectAndParseSecrets(rawInput)
    const rawMerged = withIncludedCommented(freshParsed.result, includedCommented)
    const expanded = expandRefs ? expandEnvReferences(rawMerged, currentSecrets).entries : rawMerged
    const incoming: Record<string, string> = {}
    for (const [k, v] of Object.entries(expanded)) {
      if (!excludedKeys.has(k)) incoming[k] = v
    }
    const count = Object.keys(incoming).length
    if (count === 0 && mode === 'merge') {
      toast.error('No selected secret entries found to import')
      return
    }

    const nextReplaceData: Record<string, string> = { ...incoming }
    if (mode === 'replace') {
      for (const [k, v] of Object.entries(currentSecrets)) {
        if (!(k in expanded) && excludedKeys.has(k)) {
          nextReplaceData[k] = v
        }
      }
    }

    const targetPath = `${app}/${targetEnv}`
    const expectedCas = targetVersion
    setCasConflict(null)

    try {
      const written =
        mode === 'merge' && expectedCas > 0 && !targetCanRead
          ? await client.patchKvSecret({
              mount: cleanMount,
              path: targetPath,
              data: incoming,
              cas: expectedCas,
            })
          : await client.writeKvSecret({
              mount: cleanMount,
              path: targetPath,
              data: mode === 'merge' ? { ...currentSecrets, ...incoming } : nextReplaceData,
              cas: expectedCas,
            })

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, targetPath],
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(cleanMount, targetPath),
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvList(cleanMount, app),
        }),
      ])

      toast.success(
        `Imported ${count} key${count === 1 ? '' : 's'} into ${targetEnv} (${mode}, v${written.version})`,
      )
      setProdConfirmOpen(false)
      onClose()
    } catch (err) {
      setProdConfirmOpen(false)
      if (err instanceof OpenBaoError && err.isCasConflict) {
        setCasConflict(
          `CAS conflict on ${cleanMount}/${targetPath} (expected v${expectedCas}). Refresh latest version before retrying.`,
        )
        toast.error('CAS conflict detected — refresh latest version to retry')
        return
      }
      toast.error(err instanceof Error ? err.message : 'Failed to import secrets')
    }
  }

  async function handleRefreshCas() {
    if (!targetEnv) return
    setRefreshingConflict(true)
    const targetPath = `${app}/${targetEnv}`
    try {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, targetPath],
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(cleanMount, targetPath),
        }),
      ])
      setCasConflict(null)
      toast.success(`Refreshed latest version for ${targetEnv}`)
    } finally {
      setRefreshingConflict(false)
    }
  }

  return { executeImport, handleRefreshCas, refreshingConflict }
}
