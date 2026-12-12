import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { KeyRound, Layers, SearchX } from 'lucide-react'
import { EmptyState, Table, Td, Th, THead, Tr } from '@/components/layout/page'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries } from '@/lib/openbao/queries'
import { formatDuration } from '@/lib/utils'
import {
  DeniedState,
  ErrorState,
  FILTER_MIN_ROWS,
  FilterInput,
  ScrollableTable,
  TableSkeleton,
  errorMessage,
  isDenied,
} from './access-primitives'

function mountVersionLabel(entry: {
  type: string
  optionsVersion: string
  runningPluginVersion: string
  pluginVersion: string
}): string {
  if (entry.type === 'kv' && entry.optionsVersion) return `KV v${entry.optionsVersion}`
  return entry.runningPluginVersion || entry.pluginVersion || '—'
}

export function AuthMethodsTab() {
  const client = useOpenBaoClient()
  const [filter, setFilter] = useState('')
  const query = useQuery({
    ...baoQueries.authMethods(client),
    placeholderData: keepPreviousData,
  })
  const rows = useMemo(() => {
    const all = query.data ?? []
    const q = filter.trim().toLowerCase()
    if (!q) return all
    return all.filter(
      (entry) =>
        entry.path.toLowerCase().includes(q) ||
        entry.type.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q),
    )
  }, [query.data, filter])

  const allEntries = query.data ?? []
  const showAuthTtl = allEntries.some((entry) => entry.defaultLeaseTtl > 0)
  const showAuthDescription = allEntries.some((entry) => Boolean(entry.description))

  return (
    <div className="flex flex-col gap-3">
      {allEntries.length >= FILTER_MIN_ROWS ? (
        <div className="flex justify-end">
          <FilterInput
            value={filter}
            onChange={setFilter}
            placeholder="Filter auth methods"
            label="Filter auth methods"
          />
        </div>
      ) : null}
      {query.isPending ? (
        <TableSkeleton />
      ) : query.isError && isDenied(query.error) ? (
        <DeniedState
          title="No permission to list auth methods"
          description={
            <>
              This token cannot read <span className="font-mono">sys/auth</span>.
            </>
          }
        />
      ) : query.isError ? (
        <ErrorState
          message={errorMessage(query.error, 'Failed to load auth methods')}
          onRetry={() => void query.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={filter.trim() ? <SearchX /> : <KeyRound />}
          title={filter.trim() ? 'No matching auth methods' : 'No auth methods'}
          description="Auth methods enabled on this server will appear here."
        />
      ) : (
        <ScrollableTable>
          <Table>
            <THead>
              <Tr>
                <Th>Path</Th>
                {showAuthTtl ? <Th className="w-40">Default lease TTL</Th> : null}
                {showAuthDescription ? <Th>Description</Th> : null}
              </Tr>
            </THead>
            <tbody>
              {rows.map((entry) => (
                <Tr key={entry.path}>
                  <Td className="font-mono">
                    {entry.path}
                    {entry.type ? <span className="text-fg-muted"> · {entry.type}</span> : null}
                  </Td>
                  {showAuthTtl ? (
                    <Td className="font-mono tabular-nums text-fg-muted">
                      {entry.defaultLeaseTtl > 0 ? formatDuration(entry.defaultLeaseTtl) : '—'}
                    </Td>
                  ) : null}
                  {showAuthDescription ? (
                    <Td
                      className="max-w-xs truncate text-fg-muted"
                      title={entry.description || undefined}
                    >
                      {entry.description || <span className="text-fg-subtle">—</span>}
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        </ScrollableTable>
      )}
    </div>
  )
}

export function MountsTab() {
  const client = useOpenBaoClient()
  const [filter, setFilter] = useState('')
  const query = useQuery({
    ...baoQueries.sysMounts(client),
    placeholderData: keepPreviousData,
  })
  const rows = useMemo(() => {
    const all = (query.data ?? []).filter((entry) => entry.path !== 'sys/' && entry.path !== 'sys')
    const q = filter.trim().toLowerCase()
    if (!q) return all
    return all.filter(
      (entry) =>
        entry.path.toLowerCase().includes(q) ||
        entry.type.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q),
    )
  }, [query.data, filter])

  const allMounts = (query.data ?? []).filter(
    (entry) => entry.path !== 'sys/' && entry.path !== 'sys',
  )
  const showMountVersion = allMounts.some((entry) => mountVersionLabel(entry) !== '—')
  const showMountDescription = allMounts.some((entry) => Boolean(entry.description))

  return (
    <div className="flex flex-col gap-3">
      {allMounts.length >= FILTER_MIN_ROWS ? (
        <div className="flex justify-end">
          <FilterInput
            value={filter}
            onChange={setFilter}
            placeholder="Filter mounts"
            label="Filter mounts"
          />
        </div>
      ) : null}
      {query.isPending ? (
        <TableSkeleton />
      ) : query.isError && isDenied(query.error) ? (
        <DeniedState
          title="No permission to list mounts"
          description={
            <>
              This token cannot read <span className="font-mono">sys/mounts</span>.
            </>
          }
        />
      ) : query.isError ? (
        <ErrorState
          message={errorMessage(query.error, 'Failed to load mounts')}
          onRetry={() => void query.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={filter.trim() ? <SearchX /> : <Layers />}
          title={filter.trim() ? 'No matching mounts' : 'No mounts'}
          description="Mounts enabled on this server will appear here."
        />
      ) : (
        <ScrollableTable>
          <Table>
            <THead>
              <Tr>
                <Th>Path</Th>
                <Th>Type</Th>
                {showMountVersion ? <Th>Version</Th> : null}
                {showMountDescription ? <Th>Description</Th> : null}
              </Tr>
            </THead>
            <tbody>
              {rows.map((entry) => (
                <Tr key={entry.path}>
                  <Td className="font-mono">{entry.path}</Td>
                  <Td className="font-mono text-fg-muted">{entry.type}</Td>
                  {showMountVersion ? (
                    <Td
                      className="max-w-48 truncate font-mono text-xs text-fg-muted"
                      title={mountVersionLabel(entry)}
                    >
                      {mountVersionLabel(entry)}
                    </Td>
                  ) : null}
                  {showMountDescription ? (
                    <Td
                      className="max-w-xs truncate text-fg-muted"
                      title={entry.description || undefined}
                    >
                      {entry.description || <span className="text-fg-subtle">—</span>}
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        </ScrollableTable>
      )}
    </div>
  )
}
