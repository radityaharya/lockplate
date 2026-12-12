import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { RowActions, Table, TableShell, Td, Tr } from '@/components/layout/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries } from '@/lib/openbao/queries'
import { formatRelativeTime } from '@/lib/utils'
import { KvDestroyVersionDialog } from './kv-browser-dialogs'
import { normalizeKvData, type KvVersionRow } from './kv-browser-types'

export interface KvInlineVersionsProps {
  mount: string
  secretPath: string
  versions: KvVersionRow[]
  currentVersion: number
  pending: boolean
  error: unknown
  onInvalidated: () => Promise<unknown>
}

export function KvInlineVersions({
  mount,
  secretPath,
  versions,
  currentVersion,
  pending,
  error,
  onInvalidated,
}: KvInlineVersionsProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const [destroyTarget, setDestroyTarget] = useState<number | null>(null)

  const restoreMutation = useMutation({
    mutationFn: async (version: number) => {
      const historical = await queryClient.fetchQuery(
        baoQueries.kvSecret(client, mount, secretPath, version),
      )
      const created = await client.writeKvSecret({
        mount,
        path: secretPath,
        data: normalizeKvData(historical.data),
        cas: currentVersion,
      })
      return { fromVersion: version, newVersion: created.version }
    },
    onSuccess: async ({ fromVersion, newVersion }) => {
      await onInvalidated()
      toast.success(`Restored v${fromVersion} as v${newVersion}`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to restore version')
    },
  })

  const deleteVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      await client.deleteKvVersions(mount, secretPath, [version])
      return version
    },
    onSuccess: async (version) => {
      await onInvalidated()
      toast.success(`Deleted v${version}`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to delete version')
    },
  })

  const undeleteVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      await client.undeleteKvVersions(mount, secretPath, [version])
      return version
    },
    onSuccess: async (version) => {
      await onInvalidated()
      toast.success(`Restored v${version}`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to restore version')
    },
  })

  const destroyVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      await client.destroyKvVersions(mount, secretPath, [version])
      return version
    },
    onSuccess: async (version) => {
      setDestroyTarget(null)
      await onInvalidated()
      toast.success(`Destroyed v${version}`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to destroy version')
    },
  })

  const busy =
    restoreMutation.isPending ||
    deleteVersionMutation.isPending ||
    undeleteVersionMutation.isPending ||
    destroyVersionMutation.isPending

  return (
    <div className="mt-8">
      <div className="flex items-baseline gap-2">
        <h3 className="text-base font-medium text-fg">Versions</h3>
        {pending ? (
          <Skeleton className="h-4 w-8" />
        ) : (
          <span className="text-sm text-fg-subtle tabular-nums">({versions.length})</span>
        )}
      </div>

      <div className="mt-3">
        {pending ? (
          <div aria-hidden>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex h-10 items-center border-b border-hairline">
                <Skeleton className="h-4 w-56" />
              </div>
            ))}
          </div>
        ) : error ? (
          <p className="text-sm text-danger">
            Couldn’t load versions. {error instanceof Error ? error.message : ''}
          </p>
        ) : versions.length === 0 ? (
          <p className="text-sm text-fg-muted">No versions yet.</p>
        ) : (
          <TableShell>
            <Table>
              <tbody>
                {versions.map((v) => {
                  const isCurrent = v.version === currentVersion && !v.deleted && !v.destroyed
                  return (
                    <Tr key={v.version}>
                      <Td className="w-40">
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-sm tabular-nums">v{v.version}</span>
                          {isCurrent ? <Badge variant="secondary">Current</Badge> : null}
                          {v.destroyed ? <Badge variant="danger">Destroyed</Badge> : null}
                          {v.deleted ? <Badge variant="warning">Deleted</Badge> : null}
                        </span>
                      </Td>
                      <Td>
                        <span className="text-sm text-fg-muted" title={v.createdTime ?? undefined}>
                          {v.createdTime ? formatRelativeTime(v.createdTime) : '—'}
                        </span>
                      </Td>
                      <Td className="text-right">
                        <RowActions>
                          {!v.deleted && !v.destroyed && !isCurrent ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => restoreMutation.mutate(v.version)}
                            >
                              Restore
                            </Button>
                          ) : null}
                          {!v.deleted && !v.destroyed ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => deleteVersionMutation.mutate(v.version)}
                            >
                              Delete version
                            </Button>
                          ) : null}
                          {v.deleted ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => undeleteVersionMutation.mutate(v.version)}
                            >
                              Restore
                            </Button>
                          ) : null}
                          {!v.destroyed ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => setDestroyTarget(v.version)}
                              className="text-danger hover:text-danger"
                            >
                              Destroy
                            </Button>
                          ) : null}
                        </RowActions>
                      </Td>
                    </Tr>
                  )
                })}
              </tbody>
            </Table>
          </TableShell>
        )}
      </div>

      <KvDestroyVersionDialog
        open={destroyTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDestroyTarget(null)
        }}
        mount={mount}
        secretPath={secretPath}
        version={destroyTarget}
        pending={destroyVersionMutation.isPending}
        onDestroy={() => {
          if (destroyTarget !== null) destroyVersionMutation.mutate(destroyTarget)
        }}
      />
    </div>
  )
}
