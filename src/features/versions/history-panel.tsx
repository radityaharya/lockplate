import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, MoreHorizontal, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Dot, EmptyState, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries } from '@/lib/openbao/queries'
import { cn, formatRelativeTime, normalizeMountPath, normalizeSubPath } from '@/lib/utils'

export interface VersionHistoryPanelProps {
  mount: string
  path: string
  envLabel?: string
  initialVersionA?: number
  initialVersionB?: number
}

type VersionState = 'current' | 'live' | 'deleted' | 'destroyed'

interface VersionRow {
  version: number
  createdTime: string | null
  state: VersionState
}

type DiffKind = 'added' | 'removed' | 'changed' | 'same'

const MASK = '••••••••••••'

const DIFF_META: Record<DiffKind, { label: string; dot: string }> = {
  added: { label: 'Added', dot: 'bg-success' },
  removed: { label: 'Removed', dot: 'bg-danger' },
  changed: { label: 'Changed', dot: 'bg-warning' },
  same: { label: 'Same', dot: 'bg-fg-subtle' },
}

function toStringMap(data: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!data) return out
  for (const [k, v] of Object.entries(data)) {
    if (v === null || v === undefined) continue
    out[k] = typeof v === 'string' ? v : JSON.stringify(v)
  }
  return out
}

/**
 * Version timeline + diff for one KV v2 path. Inline (no drawer): list on the left,
 * selected version compared with a base on the right.
 */
export function VersionHistoryPanel({
  mount,
  path,
  initialVersionA,
  initialVersionB,
}: VersionHistoryPanelProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const cleanMount = normalizeMountPath(mount)
  const cleanPath = normalizeSubPath(path)

  const metaQuery = useQuery(baoQueries.kvMetadata(client, cleanMount, cleanPath))
  const meta = metaQuery.data

  const versions = useMemo<VersionRow[]>(() => {
    if (!meta) return []
    return Object.entries(meta.versions)
      .map(([v, info]) => {
        const version = Number(v)
        const state: VersionState = info.destroyed
          ? 'destroyed'
          : info.deletion_time
            ? 'deleted'
            : version === meta.current_version
              ? 'current'
              : 'live'
        return { version, createdTime: info.created_time ?? null, state }
      })
      .sort((a, b) => b.version - a.version)
  }, [meta])

  const readable = (v: number | undefined) =>
    v !== undefined &&
    versions.some((r) => r.version === v && (r.state === 'current' || r.state === 'live'))

  const [selected, setSelected] = useState<number | undefined>(initialVersionB)
  const [base, setBase] = useState<number | undefined>(initialVersionA)
  const [showSame, setShowSame] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const [confirm, setConfirm] = useState<null | {
    kind: 'restore' | 'delete' | 'destroy'
    version: number
  }>(null)
  const [busy, setBusy] = useState(false)

  const selectedVersion = selected ?? versions[0]?.version
  const baseVersion =
    base ??
    versions.find(
      (r) => selectedVersion !== undefined && r.version < selectedVersion && readable(r.version),
    )?.version

  const selectedQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, cleanPath, selectedVersion),
    enabled: readable(selectedVersion),
    placeholderData: keepPreviousData,
  })
  const baseQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, cleanPath, baseVersion),
    enabled: readable(baseVersion),
    placeholderData: keepPreviousData,
  })

  const diff = useMemo(() => {
    const b = readable(selectedVersion) ? toStringMap(selectedQuery.data?.data) : {}
    const a = readable(baseVersion) ? toStringMap(baseQuery.data?.data) : {}
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) =>
      x.localeCompare(y),
    )
    return keys.map((key) => {
      const inA = key in a
      const inB = key in b
      const kind: DiffKind =
        inA && !inB ? 'removed' : !inA && inB ? 'added' : a[key] === b[key] ? 'same' : 'changed'
      return { key, kind, before: a[key], after: b[key] }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedQuery.data, baseQuery.data, selectedVersion, baseVersion, versions])

  const counts = useMemo(() => {
    const c: Record<DiffKind, number> = { added: 0, removed: 0, changed: 0, same: 0 }
    for (const row of diff) c[row.kind]++
    return c
  }, [diff])

  const rows = showSame ? diff : diff.filter((r) => r.kind !== 'same')
  const diffPending =
    (readable(selectedVersion) && selectedQuery.isPending) ||
    (readable(baseVersion) && baseQuery.isPending)

  async function invalidate() {
    await queryClient.invalidateQueries({ queryKey: ['bao', 'kv'] })
  }

  async function runConfirm() {
    if (!confirm || !meta) return
    setBusy(true)
    try {
      if (confirm.kind === 'restore') {
        const data =
          confirm.version === selectedVersion && selectedQuery.data
            ? toStringMap(selectedQuery.data.data)
            : toStringMap((await client.readKvSecret(cleanMount, cleanPath, confirm.version)).data)
        await client.writeKvSecret({
          mount: cleanMount,
          path: cleanPath,
          data,
          cas: meta.current_version,
        })
        toast.success(`Restored v${confirm.version} as v${meta.current_version + 1}`)
        setSelected(undefined)
        setBase(undefined)
      } else if (confirm.kind === 'delete') {
        await client.deleteKvVersions(cleanMount, cleanPath, [confirm.version])
        toast.success(`Deleted v${confirm.version}. It can be undeleted.`)
      } else {
        await client.destroyKvVersions(cleanMount, cleanPath, [confirm.version])
        toast.success(`Destroyed v${confirm.version}`)
      }
      await invalidate()
      setConfirm(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Operation failed')
    } finally {
      setBusy(false)
    }
  }

  async function undelete(version: number) {
    try {
      await client.undeleteKvVersions(cleanMount, cleanPath, [version])
      toast.success(`Undeleted v${version}`)
      await invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Undelete failed')
    }
  }

  if (metaQuery.isPending) {
    return (
      <div className="grid gap-6 lg:grid-cols-[300px_1fr]" aria-busy>
        <TableShell>
          {Array.from({ length: 5 }, (_, i) => (
            <div
              key={i}
              className={cn(
                'flex h-10 items-center gap-3 px-3',
                i > 0 && 'border-t border-hairline',
              )}
            >
              <Skeleton className="h-3 w-8" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </TableShell>
        <TableShell className="h-64" />
      </div>
    )
  }

  if (!meta || versions.length === 0) {
    return (
      <EmptyState title="No versions yet" description="This environment has never been written." />
    )
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[300px_1fr]">
      {/* Version list */}
      <TableShell>
        <div className="flex h-9 items-center justify-between bg-surface-elevated px-3 text-xs font-medium text-fg-muted">
          <span>Versions</span>
          <span className="font-mono text-2xs text-fg-subtle tabular-nums">
            keeps {meta.max_versions || 10}
          </span>
        </div>
        <ul>
          {versions.map((row) => {
            const isSel = row.version === selectedVersion
            const isBase = row.version === baseVersion
            return (
              <li
                key={row.version}
                className={cn(
                  'group/row flex h-10 items-center gap-2 border-t border-hairline pr-1 pl-3 transition-colors',
                  isSel ? 'border-hairline-strong bg-surface-hover' : 'hover:bg-row-hover',
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelected(row.version)
                    setBase(undefined)
                  }}
                  className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left outline-none focus-visible:underline"
                  aria-current={isSel ? 'true' : undefined}
                >
                  <span
                    className={cn(
                      'w-8 font-mono text-sm text-fg tabular-nums',
                      isSel && 'font-medium',
                    )}
                  >
                    v{row.version}
                  </span>
                  <span
                    className={cn('truncate text-xs', isSel ? 'text-fg' : 'text-fg-subtle')}
                    title={row.createdTime ? new Date(row.createdTime).toLocaleString() : undefined}
                  >
                    {formatRelativeTime(row.createdTime)}
                  </span>
                  {row.state === 'current' ? (
                    <Badge variant="secondary" className="bg-surface-elevated">
                      current
                    </Badge>
                  ) : null}
                  {row.state === 'deleted' ? <Badge variant="warning">deleted</Badge> : null}
                  {row.state === 'destroyed' ? <Badge variant="danger">destroyed</Badge> : null}
                  {isBase && !isSel ? (
                    <Badge variant="secondary" className="bg-surface-elevated">
                      base
                    </Badge>
                  ) : null}
                </button>
                {row.state !== 'destroyed' ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100"
                          aria-label={`Actions for v${row.version}`}
                        />
                      }
                    >
                      <MoreHorizontal />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {row.state === 'live' ? (
                        <DropdownMenuItem
                          onClick={() => setConfirm({ kind: 'restore', version: row.version })}
                        >
                          <RotateCcw /> Restore as new version
                        </DropdownMenuItem>
                      ) : null}
                      {row.state !== 'deleted' && !isSel ? (
                        <DropdownMenuItem onClick={() => setBase(row.version)}>
                          Compare against
                        </DropdownMenuItem>
                      ) : null}
                      {row.state === 'deleted' ? (
                        <DropdownMenuItem onClick={() => void undelete(row.version)}>
                          Undelete
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          onClick={() => setConfirm({ kind: 'delete', version: row.version })}
                        >
                          Delete version
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        destructive
                        onClick={() => setConfirm({ kind: 'destroy', version: row.version })}
                      >
                        Destroy permanently
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </li>
            )
          })}
        </ul>
      </TableShell>

      {/* Diff */}
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-medium text-fg">
            <span className="font-mono">v{selectedVersion}</span>
            <span className="text-fg-muted"> compared with </span>
          </h3>
          <Select
            value={baseVersion !== undefined ? String(baseVersion) : ''}
            onValueChange={(v) => v && setBase(Number(v))}
          >
            <SelectTrigger className="w-28 font-mono" aria-label="Base version">
              <SelectValue placeholder="nothing">
                {baseVersion !== undefined ? `v${baseVersion}` : 'nothing'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {versions
                .filter((r) => r.version !== selectedVersion && readable(r.version))
                .map((r) => (
                  <SelectItem key={r.version} value={String(r.version)}>
                    <span className="font-mono">v{r.version}</span>
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <div className="ml-auto flex items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-fg-muted">
              <Switch size="sm" checked={showSame} onCheckedChange={setShowSame} />
              Show unchanged
            </label>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={revealed}
              onClick={() => setRevealed((r) => !r)}
            >
              {revealed ? <EyeOff /> : <Eye />}
              {revealed ? 'Mask' : 'Reveal'}
            </Button>
            {selectedVersion !== undefined &&
            versions.find((r) => r.version === selectedVersion)?.state === 'live' ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirm({ kind: 'restore', version: selectedVersion })}
              >
                <RotateCcw /> Restore v{selectedVersion}
              </Button>
            ) : null}
          </div>
        </div>

        <p className="text-sm text-fg-muted">
          {!readable(selectedVersion) ? (
            `v${selectedVersion} is ${versions.find((r) => r.version === selectedVersion)?.state ?? 'unavailable'}; its data can't be read.`
          ) : diffPending ? (
            <span className="inline-block h-3 w-48 animate-pulse rounded-sm bg-surface-hover align-middle" />
          ) : (
            <>
              <span className="text-fg tabular-nums">{counts.added}</span> added ·{' '}
              <span className="text-fg tabular-nums">{counts.removed}</span> removed ·{' '}
              <span className="text-fg tabular-nums">{counts.changed}</span> changed ·{' '}
              <span className="text-fg tabular-nums">{counts.same}</span> unchanged
            </>
          )}
        </p>

        {readable(selectedVersion) ? (
          <div className="hidden sm:block">
            <TableShell>
              <Table className="table-fixed">
                <THead>
                  <tr>
                    <Th>Key</Th>
                    <Th className="w-50">
                      {baseVersion !== undefined ? (
                        <span className="font-mono">v{baseVersion}</span>
                      ) : (
                        'Before'
                      )}
                    </Th>
                    <Th className="w-50">
                      <span className="font-mono">v{selectedVersion}</span>
                    </Th>
                    <Th className="w-28">Change</Th>
                  </tr>
                </THead>
                <tbody>
                  {diffPending ? (
                    Array.from({ length: 4 }, (_, i) => (
                      <Tr key={i}>
                        <Td>
                          <Skeleton className="h-3 w-32" />
                        </Td>
                        <Td>
                          <Skeleton className="h-3 w-24" />
                        </Td>
                        <Td>
                          <Skeleton className="h-3 w-24" />
                        </Td>
                        <Td>
                          <Skeleton className="h-3 w-14" />
                        </Td>
                      </Tr>
                    ))
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-10 text-center text-sm text-fg-muted">
                        No changes between these versions.
                      </td>
                    </tr>
                  ) : (
                    rows.map((row) => (
                      <Tr key={row.key} className={cn(row.kind === 'same' && 'text-fg-muted')}>
                        <Td className="truncate font-mono" title={row.key}>
                          {row.key}
                        </Td>
                        <Td
                          className="truncate font-mono"
                          title={revealed ? row.before : undefined}
                        >
                          <Value value={row.before} revealed={revealed} />
                        </Td>
                        <Td className="truncate font-mono" title={revealed ? row.after : undefined}>
                          <Value value={row.after} revealed={revealed} />
                        </Td>
                        <Td>
                          <span className="inline-flex items-center gap-1.5 text-sm">
                            <Dot className={DIFF_META[row.kind].dot} />
                            {DIFF_META[row.kind].label}
                          </span>
                        </Td>
                      </Tr>
                    ))
                  )}
                </tbody>
              </Table>
            </TableShell>
          </div>
        ) : null}

        {readable(selectedVersion) ? (
          <div className="space-y-2 sm:hidden">
            {diffPending ? (
              Array.from({ length: 4 }, (_, i) => (
                <div
                  key={i}
                  className="space-y-2 rounded-lg border border-hairline bg-row px-3 py-3"
                >
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-3 w-48" />
                </div>
              ))
            ) : rows.length === 0 ? (
              <p className="px-1 py-6 text-sm text-fg-muted">No changes between these versions.</p>
            ) : (
              rows.map((row) => (
                <div key={row.key} className="rounded-lg border border-hairline bg-row px-3 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 flex-1 font-mono text-sm break-all" title={row.key}>
                      {row.key}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-sm">
                      <Dot className={DIFF_META[row.kind].dot} />
                      {DIFF_META[row.kind].label}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-3 font-mono text-sm">
                    <div className="min-w-0">
                      <p className="text-2xs text-fg-subtle">
                        {baseVersion !== undefined ? `v${baseVersion}` : 'Before'}
                      </p>
                      <p className="mt-0.5 truncate" title={revealed ? row.before : undefined}>
                        <Value value={row.before} revealed={revealed} />
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="font-mono text-2xs text-fg-subtle">v{selectedVersion}</p>
                      <p className="mt-0.5 truncate" title={revealed ? row.after : undefined}>
                        <Value value={row.after} revealed={revealed} />
                      </p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === 'restore'
                ? `Restore v${confirm.version}?`
                : confirm?.kind === 'delete'
                  ? `Delete v${confirm?.version}?`
                  : `Destroy v${confirm?.version}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'restore'
                ? `Writes v${confirm.version}'s data as a new version (v${(meta.current_version ?? 0) + 1}). History is kept.`
                : confirm?.kind === 'delete'
                  ? 'Soft-deletes this version. Its data stays recoverable with Undelete.'
                  : 'Permanently removes this version’s data. This cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant={confirm?.kind === 'restore' ? 'default' : 'destructive'}
              onClick={() => void runConfirm()}
              disabled={busy}
            >
              {busy
                ? 'Working…'
                : confirm?.kind === 'restore'
                  ? 'Restore'
                  : confirm?.kind === 'delete'
                    ? 'Delete version'
                    : 'Destroy'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function Value({ value, revealed }: { value: string | undefined; revealed: boolean }) {
  if (value === undefined) return <span className="text-fg-subtle">—</span>
  if (!revealed) return <span className="text-fg-subtle">{MASK}</span>
  return <span>{value === '' ? '(empty)' : value}</span>
}
