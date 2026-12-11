import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderTree,
  History,
  KeyRound,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import {
  PageHeader,
  PageWide,
  PropertyList,
  RowActions,
  Table,
  TableShell,
  Td,
  Th,
  THead,
  Tr,
} from '@/components/layout/page'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import {
  cn,
  copyToClipboard,
  formatFormError,
  formatRelativeTime,
  normalizeMountPath,
  normalizeSubPath,
} from '@/lib/utils'

export interface KvBrowserViewProps {
  mount: string
  path: string
  selectedSecret?: string
  onNavigate: (next: { path: string; secret?: string }) => void
}

interface EditableKvRow {
  id: string
  key: string
  value: string
}

interface SecretEditorDraft {
  syncKey: string
  baseVersion: number
  rows: EditableKvRow[]
  dirty: boolean
}

const MASK = '•'.repeat(12)

const newSecretSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1, 'Secret path is required')
    .refine((val) => !val.endsWith('/'), 'Path cannot end with a trailing slash'),
})

function normalizeKvData(data: Record<string, unknown> | null | undefined): Record<string, string> {
  if (!data) return {}
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(data)) {
    if (v === null || v === undefined) continue
    result[k] = typeof v === 'string' ? v : JSON.stringify(v)
  }
  return result
}

function recordToRows(data: Record<string, string>): EditableKvRow[] {
  return Object.entries(data)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value], index) => ({
      id: `row-${index}-${key}`,
      key,
      value,
    }))
}

function rowsToRecord(rows: EditableKvRow[]): {
  record: Record<string, string>
  error: string | null
} {
  const record: Record<string, string> = {}
  const seen = new Set<string>()
  for (const row of rows) {
    const trimmedKey = row.key.trim()
    if (!trimmedKey) {
      return { record: {}, error: 'All rows must have a key name.' }
    }
    if (seen.has(trimmedKey)) {
      return { record: {}, error: `Duplicate key "${trimmedKey}".` }
    }
    seen.add(trimmedKey)
    record[trimmedKey] = row.value
  }
  return { record, error: null }
}

function joinKvPath(base: string, segment: string): string {
  const cleanBase = normalizeSubPath(base)
  const cleanSeg = normalizeSubPath(segment)
  if (!cleanBase) return cleanSeg
  if (!cleanSeg) return cleanBase
  return `${cleanBase}/${cleanSeg}`
}

function parentKvPath(fullPath: string): string {
  const clean = normalizeSubPath(fullPath)
  if (!clean.includes('/')) return ''
  const parts = clean.split('/')
  parts.pop()
  return parts.join('/')
}

let rowCounter = 0
function nextRowId(): string {
  rowCounter += 1
  return `kv-row-${rowCounter}`
}

export function KvBrowserView({ mount, path, selectedSecret, onNavigate }: KvBrowserViewProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const cleanMount = normalizeMountPath(mount)
  const cleanPath = normalizeSubPath(path)

  const [treeSearch, setTreeSearch] = useState('')
  const [debouncedTreeSearch] = useDebouncedValue(treeSearch, { wait: 150 })
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<SecretEditorDraft | null>(null)
  const [globalRevealed, setGlobalRevealed] = useState(false)
  const [revealedOverrides, setRevealedOverrides] = useState<Record<string, boolean>>({})
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null)
  const [casConflict, setCasConflict] = useState<string | null>(null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [destroyTarget, setDestroyTarget] = useState<number | null>(null)
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [newRows, setNewRows] = useState<EditableKvRow[]>([{ id: 'new-0', key: '', value: '' }])

  const listQuery = useQuery({
    ...baoQueries.kvList(client, cleanMount, cleanPath),
    placeholderData: (prev) => prev,
  })

  const entries = useMemo(() => listQuery.data ?? [], [listQuery.data])

  // Resolve selectedSecret whether passed as full mount-relative path or leaf name
  const resolvedSecretPath = (() => {
    if (!selectedSecret) return ''
    const cleanSelected = normalizeSubPath(selectedSecret)
    if (!cleanSelected) return ''
    if (cleanPath && !cleanSelected.includes('/') && entries.includes(cleanSelected)) {
      return joinKvPath(cleanPath, cleanSelected)
    }
    return cleanSelected
  })()

  // Reset per-secret UI state during render when the selected secret changes
  // (React's documented pattern for deriving state from changed inputs).
  const [prevSecretPath, setPrevSecretPath] = useState(resolvedSecretPath)
  if (prevSecretPath !== resolvedSecretPath) {
    setPrevSecretPath(resolvedSecretPath)
    setEditing(false)
    setDraft(null)
    setCasConflict(null)
    setGlobalRevealed(false)
    setRevealedOverrides({})
    setVersionsOpen(false)
  }

  const secretQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, resolvedSecretPath),
    enabled: Boolean(cleanMount && resolvedSecretPath),
  })

  const metadataQuery = useQuery({
    ...baoQueries.kvMetadata(client, cleanMount, resolvedSecretPath),
    enabled: Boolean(cleanMount && resolvedSecretPath),
  })

  const serverSecretMap = useMemo(() => normalizeKvData(secretQuery.data?.data), [secretQuery.data])
  const serverRows = useMemo(() => recordToRows(serverSecretMap), [serverSecretMap])

  const loadedSecretVersion =
    secretQuery.data?.metadata.version ?? metadataQuery.data?.current_version ?? 0

  const syncKey = `${cleanMount}:${resolvedSecretPath}:${secretQuery.dataUpdatedAt}`
  const activeDraft = draft && draft.syncKey === syncKey ? draft : null
  const currentVersion = activeDraft ? activeDraft.baseVersion : loadedSecretVersion
  const rows = editing && activeDraft ? activeDraft.rows : serverRows
  const dirty = editing && activeDraft ? activeDraft.dirty : false

  function updateDraft(updater: (base: SecretEditorDraft) => SecretEditorDraft) {
    setDraft((prev) => {
      const base: SecretEditorDraft =
        prev && prev.syncKey === syncKey
          ? prev
          : {
              syncKey,
              baseVersion: loadedSecretVersion,
              rows: serverRows,
              dirty: false,
            }
      return updater(base)
    })
  }

  // Split folders & leaves from kvList
  const { folders, leaves } = useMemo(() => {
    const needle = debouncedTreeSearch.trim().toLowerCase()
    const folderItems: string[] = []
    const leafItems: string[] = []
    for (const entry of entries) {
      if (entry.endsWith('/')) {
        const name = entry.slice(0, -1)
        if (!needle || name.toLowerCase().includes(needle)) {
          folderItems.push(name)
        }
      } else {
        if (!needle || entry.toLowerCase().includes(needle)) {
          leafItems.push(entry)
        }
      }
    }
    folderItems.sort((a, b) => a.localeCompare(b))
    leafItems.sort((a, b) => a.localeCompare(b))
    return { folders: folderItems, leaves: leafItems }
  }, [entries, debouncedTreeSearch])

  const breadcrumbs = cleanPath
    ? cleanPath.split('/').map((label, index, segments) => ({
        label,
        path: segments.slice(0, index + 1).join('/'),
      }))
    : []

  const tableValidation = useMemo(() => rowsToRecord(rows), [rows])

  const activeRecord = useMemo(() => {
    if (!dirty) return serverSecretMap
    return tableValidation.error ? serverSecretMap : tableValidation.record
  }, [dirty, serverSecretMap, tableValidation])

  function handleSelectSecret(fullPath: string) {
    onNavigate({ path: cleanPath, secret: fullPath })
  }

  function handleNavigateFolder(nextPath: string) {
    onNavigate({ path: nextPath })
  }

  function handleAddRow() {
    const id = nextRowId()
    updateDraft((base) => ({
      ...base,
      rows: [...base.rows, { id, key: '', value: '' }],
      dirty: true,
    }))
    setRevealedOverrides((prev) => ({ ...prev, [id]: true }))
  }

  function handleUpdateRow(id: string, field: 'key' | 'value', val: string) {
    updateDraft((base) => ({
      ...base,
      rows: base.rows.map((r) => (r.id === id ? { ...r, [field]: val } : r)),
      dirty: true,
    }))
  }

  function handleRemoveRow(id: string) {
    updateDraft((base) => ({
      ...base,
      rows: base.rows.filter((r) => r.id !== id),
      dirty: true,
    }))
  }

  function startEditing() {
    updateDraft((base) => ({ ...base }))
    setEditing(true)
  }

  function handleDiscardChanges() {
    setDraft(null)
    setCasConflict(null)
    setEditing(false)
  }

  async function handleCopyRowValue(row: EditableKvRow) {
    const ok = await copyToClipboard(row.value)
    if (!ok) {
      toast.error('Failed to copy value')
      return
    }
    setCopiedRowId(row.id)
    toast.success(`Copied ${row.key || 'value'}`)
    window.setTimeout(() => setCopiedRowId(null), 1500)
  }

  async function handleCopyJson() {
    const ok = await copyToClipboard(JSON.stringify(activeRecord, null, 2))
    if (!ok) {
      toast.error('Failed to copy JSON')
      return
    }
    toast.success('Copied JSON')
  }

  function invalidateSecret() {
    return Promise.all([
      queryClient.invalidateQueries({
        queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, resolvedSecretPath],
      }),
      queryClient.invalidateQueries({
        queryKey: baoQueryKeys.kvMetadata(cleanMount, resolvedSecretPath),
      }),
      queryClient.invalidateQueries({
        queryKey: baoQueryKeys.kvList(cleanMount, cleanPath),
      }),
    ])
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!resolvedSecretPath) throw new Error('No secret selected')
      const built = rowsToRecord(rows)
      if (built.error) throw new Error(built.error)
      return client.writeKvSecret({
        mount: cleanMount,
        path: resolvedSecretPath,
        data: built.record,
        cas: currentVersion,
      })
    },
    onSuccess: async (written) => {
      setDraft(null)
      setCasConflict(null)
      setEditing(false)
      await invalidateSecret()
      toast.success(`Saved ${resolvedSecretPath} (v${written.version})`)
    },
    onError: (err) => {
      if (err instanceof OpenBaoError && err.isCasConflict) {
        setCasConflict(
          `This secret changed since v${currentVersion}. Reload the latest version before saving again.`,
        )
        toast.error('CAS conflict detected')
        return
      }
      toast.error(err instanceof Error ? err.message : 'Failed to save secret')
    },
  })

  const deletePathMutation = useMutation({
    mutationFn: async () => {
      if (!resolvedSecretPath) throw new Error('No secret selected')
      await client.deleteKvMetadata(cleanMount, resolvedSecretPath)
      return resolvedSecretPath
    },
    onSuccess: async (deletedPath) => {
      setDeleteDialogOpen(false)
      setDraft(null)
      setEditing(false)
      const parentDir = parentKvPath(deletedPath)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(cleanMount, cleanPath) }),
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(cleanMount, parentDir) }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(cleanMount, deletedPath),
        }),
        queryClient.invalidateQueries({
          queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, deletedPath],
        }),
      ])
      toast.success(`Deleted ${cleanMount}/${deletedPath}`)
      onNavigate({ path: cleanPath })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to delete secret')
    },
  })

  const restoreMutation = useMutation({
    mutationFn: async (version: number) => {
      const historical = await queryClient.fetchQuery(
        baoQueries.kvSecret(client, cleanMount, resolvedSecretPath, version),
      )
      const created = await client.writeKvSecret({
        mount: cleanMount,
        path: resolvedSecretPath,
        data: normalizeKvData(historical.data),
        cas: currentVersion,
      })
      return { fromVersion: version, newVersion: created.version }
    },
    onSuccess: async ({ fromVersion, newVersion }) => {
      await invalidateSecret()
      toast.success(`Restored v${fromVersion} as v${newVersion}`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to restore version')
    },
  })

  const deleteVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      await client.deleteKvVersions(cleanMount, resolvedSecretPath, [version])
      return version
    },
    onSuccess: async (version) => {
      await invalidateSecret()
      toast.success(`Deleted v${version}`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to delete version')
    },
  })

  const undeleteVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      await client.undeleteKvVersions(cleanMount, resolvedSecretPath, [version])
      return version
    },
    onSuccess: async (version) => {
      await invalidateSecret()
      toast.success(`Restored v${version}`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to restore version')
    },
  })

  const destroyVersionMutation = useMutation({
    mutationFn: async (version: number) => {
      await client.destroyKvVersions(cleanMount, resolvedSecretPath, [version])
      return version
    },
    onSuccess: async (version) => {
      setDestroyTarget(null)
      await invalidateSecret()
      toast.success(`Destroyed v${version}`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to destroy version')
    },
  })

  const createForm = useForm({
    defaultValues: {
      path: cleanPath ? `${cleanPath}/` : '',
    },
    validators: {
      onSubmit: newSecretSchema,
    },
    onSubmit: async ({ value }) => {
      const cleanNewPath = normalizeSubPath(value.path)
      if (!cleanNewPath) {
        toast.error('Secret path is required')
        return
      }
      const nonEmptyRows = newRows.filter((r) => r.key.trim() !== '' || r.value !== '')
      const built = rowsToRecord(
        nonEmptyRows.length > 0 ? nonEmptyRows : [{ id: 'init', key: 'KEY', value: '' }],
      )
      if (built.error) {
        toast.error(built.error)
        return
      }
      try {
        await client.writeKvSecret({
          mount: cleanMount,
          path: cleanNewPath,
          data: built.record,
          cas: 0,
        })
        const parentDir = parentKvPath(cleanNewPath)
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(cleanMount, cleanPath) }),
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(cleanMount, parentDir) }),
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(cleanMount, '') }),
        ])
        setCreateDialogOpen(false)
        toast.success(`Created ${cleanMount}/${cleanNewPath}`)
        onNavigate({ path: parentDir, secret: cleanNewPath })
      } catch (err) {
        if (err instanceof OpenBaoError && err.isCasConflict) {
          toast.error(`Secret "${cleanNewPath}" already exists`)
          return
        }
        toast.error(err instanceof Error ? err.message : 'Failed to create secret')
      }
    },
  })

  function openCreateSecretDialog() {
    const prefix = cleanPath ? `${cleanPath}/` : ''
    createForm.reset({ path: prefix })
    setNewRows([{ id: nextRowId(), key: '', value: '' }])
    setCreateDialogOpen(true)
  }

  async function handleReloadSecret() {
    if (!resolvedSecretPath) return
    setCasConflict(null)
    setDraft(null)
    setEditing(false)
    await Promise.all([secretQuery.refetch(), metadataQuery.refetch()])
  }

  const secretLeafName = resolvedSecretPath.split('/').pop() || resolvedSecretPath
  const secretSegments = resolvedSecretPath.split('/').filter(Boolean)
  const isAppEnvPath = secretSegments.length === 2
  const validationError = editing ? tableValidation.error : null

  const versions = useMemo(() => {
    const raw = metadataQuery.data?.versions ?? {}
    return Object.entries(raw)
      .map(([verKey, info]) => {
        const version = Number(verKey)
        const deleted = Boolean(info.deletion_time) && !info.destroyed
        return {
          version,
          createdTime: info.created_time ?? null,
          deleted,
          destroyed: Boolean(info.destroyed),
        }
      })
      .filter((v) => Number.isFinite(v.version))
      .sort((a, b) => b.version - a.version)
  }, [metadataQuery.data])

  const meta = metadataQuery.data

  return (
    <PageWide>
      <PageHeader
        title="Browse"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              className="hidden sm:inline-flex"
              onClick={() => void listQuery.refetch()}
              disabled={listQuery.isFetching}
            >
              <RefreshCw className={cn('size-3.5', listQuery.isFetching && 'animate-spin')} />
              Refresh
            </Button>
            <Button size="sm" onClick={openCreateSecretDialog}>
              <Plus className="size-3.5" />
              New secret
            </Button>
          </>
        }
      />

      <nav aria-label="Path" className="mt-5 flex flex-wrap items-center gap-1 font-mono text-sm">
        <button
          type="button"
          onClick={() => handleNavigateFolder('')}
          className={cn(
            'cursor-pointer rounded-sm px-0 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            cleanPath ? 'text-fg-muted hover:text-fg' : 'font-medium text-fg',
          )}
        >
          {cleanMount}
        </button>
        {breadcrumbs.map((crumb, idx) => {
          const isLast = idx === breadcrumbs.length - 1
          return (
            <span key={crumb.path} className="flex items-center gap-1">
              <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden />
              <button
                type="button"
                onClick={() => handleNavigateFolder(crumb.path)}
                className={cn(
                  'cursor-pointer rounded-sm px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                  isLast ? 'font-medium text-fg' : 'text-fg-muted hover:text-fg',
                )}
              >
                {crumb.label}
              </button>
            </span>
          )
        })}
        {resolvedSecretPath && secretLeafName && resolvedSecretPath !== cleanPath ? (
          <span className="flex items-center gap-1">
            <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden />
            <span className="px-1 py-0.5 font-medium text-fg">{secretLeafName}</span>
          </span>
        ) : null}
      </nav>

      <div className="mt-4 grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* Tree */}
        <aside className="min-w-0">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={treeSearch}
              onChange={(e) => setTreeSearch(e.target.value)}
              placeholder="Filter"
              aria-label="Filter folders and secrets"
              className="pl-8"
            />
          </div>

          <div className="overflow-hidden rounded-lg border border-hairline bg-row">
            <div className="max-h-[560px] overflow-y-auto">
              {cleanPath ? (
                <button
                  type="button"
                  onClick={() => handleNavigateFolder(parentKvPath(cleanPath))}
                  className="flex h-9 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-sm text-fg-muted outline-none hover:bg-row-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <ArrowUp className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                  <span className="font-mono">..</span>
                </button>
              ) : null}

              {listQuery.isPending ? (
                <div aria-hidden>
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="flex h-9 items-center px-3">
                      <Skeleton className="h-4 w-2/3" />
                    </div>
                  ))}
                </div>
              ) : listQuery.isError ? (
                <div className="px-3 py-4">
                  <p className="text-sm text-danger">
                    {listQuery.error instanceof Error
                      ? listQuery.error.message
                      : 'Unable to list this path.'}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-3"
                    onClick={() => void listQuery.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              ) : folders.length === 0 && leaves.length === 0 ? (
                <p className="px-3 py-8 text-sm text-fg-muted">
                  {entries.length === 0 ? 'This folder is empty.' : 'No items match the filter.'}
                </p>
              ) : (
                <>
                  {folders.map((folder) => (
                    <button
                      key={`dir-${folder}`}
                      type="button"
                      onClick={() => handleNavigateFolder(joinKvPath(cleanPath, folder))}
                      className="flex h-9 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-sm text-fg-muted outline-none hover:bg-row-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                    >
                      <Folder className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                      <span className="truncate font-mono">{folder}/</span>
                    </button>
                  ))}
                  {leaves.map((leaf) => {
                    const fullPath = joinKvPath(cleanPath, leaf)
                    const isActive = resolvedSecretPath === fullPath || selectedSecret === leaf
                    return (
                      <button
                        key={`leaf-${leaf}`}
                        type="button"
                        onClick={() => handleSelectSecret(fullPath)}
                        aria-current={isActive ? 'true' : undefined}
                        className={cn(
                          'flex h-9 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                          isActive
                            ? 'bg-surface-hover font-medium text-fg'
                            : 'text-fg-muted hover:bg-row-hover hover:text-fg',
                        )}
                      >
                        <KeyRound
                          className={cn('size-4 shrink-0', isActive ? 'text-fg' : 'text-fg-subtle')}
                          aria-hidden
                        />
                        <span className="truncate font-mono">{leaf}</span>
                      </button>
                    )
                  })}
                </>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-hairline px-3 py-2 text-2xs text-fg-subtle tabular-nums">
              <span>
                {folders.length} folder{folders.length === 1 ? '' : 's'}
              </span>
              <span>
                {leaves.length} secret{leaves.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </aside>

        {/* Detail */}
        <section className="min-w-0">
          {!resolvedSecretPath ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-hairline-strong px-6 py-8">
              <FolderTree className="size-5 text-fg-subtle" aria-hidden />
              <p className="text-sm font-medium text-fg">Select a secret</p>
              <p className="max-w-md text-sm text-fg-muted">
                Choose a secret from{' '}
                <span className="font-mono">
                  {cleanMount}
                  {cleanPath ? `/${cleanPath}` : ''}
                </span>{' '}
                to view its values.
              </p>
              <div className="mt-2">
                <Button size="sm" variant="secondary" onClick={openCreateSecretDialog}>
                  <Plus className="size-3.5" />
                  New secret
                </Button>
              </div>
            </div>
          ) : secretQuery.isPending ? (
            <div aria-hidden>
              <Skeleton className="h-6 w-64" />
              <div className="mt-5 grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5 sm:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex flex-col gap-1.5">
                    <Skeleton className="h-3 w-14" />
                    <Skeleton className="h-4 w-20" />
                  </div>
                ))}
              </div>
              <div className="mt-6 overflow-hidden rounded-lg border border-hairline bg-row">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="flex h-10 items-center gap-4 border-t border-hairline px-3 first:border-t-0"
                  >
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-4 w-48" />
                  </div>
                ))}
              </div>
            </div>
          ) : secretQuery.isError ? (
            <div>
              <p className="text-sm text-danger">
                Couldn’t read{' '}
                <span className="font-mono">
                  {cleanMount}/{resolvedSecretPath}
                </span>
                . {secretQuery.error instanceof Error ? secretQuery.error.message : ''}
              </p>
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void handleReloadSecret()}>
                  Retry
                </Button>
                {meta ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-expanded={versionsOpen}
                    onClick={() => setVersionsOpen((o) => !o)}
                  >
                    <History className="size-3.5" />
                    Versions
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate font-mono text-base font-medium text-fg">
                    {cleanMount}/{resolvedSecretPath}
                  </h2>
                  {isAppEnvPath ? (
                    <Link
                      to="/apps/$mount/$app"
                      params={{ mount: cleanMount, app: secretSegments[0] ?? '' }}
                      className="mt-1 inline-flex items-center gap-1 text-sm text-fg-muted outline-none underline-offset-4 hover:text-fg hover:underline focus-visible:ring-2 focus-visible:ring-accent/40"
                    >
                      Open in application view
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {editing ? null : (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-pressed={globalRevealed}
                      onClick={() => {
                        setGlobalRevealed((v) => !v)
                        setRevealedOverrides({})
                      }}
                    >
                      {globalRevealed ? <EyeOff /> : <Eye />}
                      {globalRevealed ? 'Mask' : 'Reveal'}
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => void handleCopyJson()}>
                    <Copy className="size-3.5" />
                    Copy as JSON
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'px-2')}
                      aria-label="More actions for this secret"
                    >
                      <MoreHorizontal className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        aria-expanded={versionsOpen}
                        onClick={() => setVersionsOpen((o) => !o)}
                      >
                        <History className="size-4" />
                        {versionsOpen ? 'Hide versions' : 'Versions'}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem destructive onClick={() => setDeleteDialogOpen(true)}>
                        <Trash2 className="size-4" />
                        Delete secret
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  {editing ? (
                    <>
                      <Button size="sm" variant="secondary" onClick={handleDiscardChanges}>
                        Discard
                      </Button>
                      <Button
                        size="sm"
                        disabled={!dirty || Boolean(validationError) || saveMutation.isPending}
                        onClick={() => saveMutation.mutate()}
                      >
                        {saveMutation.isPending ? 'Saving…' : 'Save'}
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={startEditing}>
                      Edit
                    </Button>
                  )}
                </div>
              </div>

              <div className="mt-5">
                <PropertyList
                  columns={3}
                  items={[
                    {
                      label: 'Version',
                      mono: true,
                      value: `v${currentVersion}`,
                    },
                    {
                      label: 'Created',
                      value: metadataQuery.isPending ? (
                        <Skeleton className="h-4 w-24" />
                      ) : meta?.created_time ? (
                        <span title={meta.created_time}>
                          {formatRelativeTime(meta.created_time)}
                        </span>
                      ) : (
                        '—'
                      ),
                    },
                    {
                      label: 'Updated',
                      value: metadataQuery.isPending ? (
                        <Skeleton className="h-4 w-24" />
                      ) : meta?.updated_time ? (
                        <span title={meta.updated_time}>
                          {formatRelativeTime(meta.updated_time)}
                        </span>
                      ) : (
                        '—'
                      ),
                    },
                    {
                      label: 'Versions kept',
                      mono: true,
                      value: metadataQuery.isPending ? (
                        <Skeleton className="h-4 w-16" />
                      ) : meta ? (
                        meta.max_versions > 0 ? (
                          `${versions.length} of ${meta.max_versions}`
                        ) : (
                          `${versions.length}`
                        )
                      ) : (
                        '—'
                      ),
                    },
                    {
                      label: 'CAS required',
                      value: metadataQuery.isPending ? (
                        <Skeleton className="h-4 w-10" />
                      ) : meta ? (
                        meta.cas_required ? (
                          'Yes'
                        ) : (
                          'No'
                        )
                      ) : (
                        '—'
                      ),
                    },
                  ]}
                />
              </div>

              {editing ? (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm">
                    {dirty ? (
                      <span className="inline-flex items-center gap-1.5 text-warning">
                        <span aria-hidden className="size-1.5 rounded-full bg-warning" />
                        Unsaved changes
                      </span>
                    ) : (
                      <span className="text-fg-muted">
                        Saving writes a new version (CAS v{currentVersion}).
                      </span>
                    )}
                  </span>
                  {validationError ? (
                    <p className="text-sm text-danger">{validationError}</p>
                  ) : null}
                </div>
              ) : null}

              {casConflict ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-2">
                  <p className="text-sm text-danger">{casConflict}</p>
                  <Button size="sm" variant="secondary" onClick={() => void handleReloadSecret()}>
                    <RefreshCw className="size-3.5" />
                    Reload latest
                  </Button>
                </div>
              ) : null}

              <div className="mt-4">
                <TableShell>
                  <Table>
                    <THead>
                      <Tr>
                        <Th className="w-64">Key</Th>
                        <Th>Value</Th>
                        <Th className="w-26" aria-label="" />
                      </Tr>
                    </THead>
                    <tbody>
                      {rows.length === 0 ? (
                        <Tr>
                          <Td colSpan={3} className="py-8 text-center text-sm text-fg-muted">
                            No keys in this secret.
                          </Td>
                        </Tr>
                      ) : (
                        rows.map((row) => {
                          const isRevealed = revealedOverrides[row.id] ?? globalRevealed
                          const isMultiline = row.value.includes('\n')
                          return (
                            <Tr key={row.id} className={cn(editing && 'h-auto')}>
                              <Td className="max-w-64">
                                {editing ? (
                                  <Input
                                    value={row.key}
                                    onChange={(e) => handleUpdateRow(row.id, 'key', e.target.value)}
                                    placeholder="KEY_NAME"
                                    aria-label={`Key name for row ${row.key || ''}`}
                                    className="h-8 font-mono"
                                  />
                                ) : (
                                  <span
                                    className="block truncate font-mono text-sm"
                                    title={row.key}
                                  >
                                    {row.key}
                                  </span>
                                )}
                              </Td>
                              <Td>
                                {editing ? (
                                  isMultiline && !isRevealed ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRevealedOverrides((prev) => ({
                                          ...prev,
                                          [row.id]: true,
                                        }))
                                      }
                                      className="flex h-8 w-full cursor-pointer items-center justify-between rounded-md border border-hairline bg-surface px-2.5 font-mono text-sm text-fg-subtle outline-none hover:border-hairline-strong focus-visible:ring-2 focus-visible:ring-accent/40"
                                      title="Reveal multiline value before editing"
                                    >
                                      <span>{MASK}</span>
                                      <span className="text-xs text-fg-muted">Reveal</span>
                                    </button>
                                  ) : isMultiline && isRevealed ? (
                                    <Textarea
                                      value={row.value}
                                      onChange={(e) =>
                                        handleUpdateRow(row.id, 'value', e.target.value)
                                      }
                                      rows={3}
                                      aria-label={`Value for ${row.key}`}
                                      className="font-mono"
                                    />
                                  ) : (
                                    <Input
                                      type={isRevealed ? 'text' : 'password'}
                                      value={row.value}
                                      onChange={(e) =>
                                        handleUpdateRow(row.id, 'value', e.target.value)
                                      }
                                      placeholder="value"
                                      aria-label={`Value for ${row.key}`}
                                      className="h-8 font-mono"
                                    />
                                  )
                                ) : (
                                  <span
                                    className="block truncate font-mono text-sm"
                                    title={isRevealed ? row.value : undefined}
                                  >
                                    {isRevealed ? (
                                      row.value || <span className="text-fg-subtle">(empty)</span>
                                    ) : (
                                      <>
                                        <span aria-hidden className="text-fg-subtle">
                                          {MASK}
                                        </span>
                                        <span className="sr-only">Masked value</span>
                                      </>
                                    )}
                                  </span>
                                )}
                              </Td>
                              <Td>
                                <RowActions>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    onClick={() =>
                                      setRevealedOverrides((prev) => ({
                                        ...prev,
                                        [row.id]: !(prev[row.id] ?? globalRevealed),
                                      }))
                                    }
                                    aria-label={
                                      isRevealed ? `Hide ${row.key}` : `Reveal ${row.key}`
                                    }
                                    title={isRevealed ? 'Hide value' : 'Reveal value'}
                                  >
                                    {isRevealed ? (
                                      <EyeOff className="size-3.5" />
                                    ) : (
                                      <Eye className="size-3.5" />
                                    )}
                                  </Button>
                                  {editing ? (
                                    <Button
                                      size="icon-sm"
                                      variant="ghost"
                                      onClick={() => handleRemoveRow(row.id)}
                                      aria-label={`Remove ${row.key}`}
                                      title="Remove key"
                                      className="hover:text-danger"
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  ) : (
                                    <Button
                                      size="icon-sm"
                                      variant="ghost"
                                      onClick={() => void handleCopyRowValue(row)}
                                      aria-label={`Copy value of ${row.key}`}
                                      title="Copy value"
                                    >
                                      {copiedRowId === row.id ? (
                                        <Check className="size-3.5 text-success" />
                                      ) : (
                                        <Copy className="size-3.5" />
                                      )}
                                    </Button>
                                  )}
                                </RowActions>
                              </Td>
                            </Tr>
                          )
                        })
                      )}
                      {editing ? (
                        <Tr>
                          <Td colSpan={3} className="py-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="-ml-2.5"
                              onClick={handleAddRow}
                            >
                              <Plus className="size-3.5" />
                              Add key
                            </Button>
                          </Td>
                        </Tr>
                      ) : null}
                    </tbody>
                  </Table>
                </TableShell>
              </div>
            </>
          )}

          {/* Inline versions */}
          {resolvedSecretPath && versionsOpen ? (
            <div className="mt-8">
              <div className="flex items-baseline gap-2">
                <h3 className="text-base font-medium text-fg">Versions</h3>
                {metadataQuery.isPending ? (
                  <Skeleton className="h-4 w-8" />
                ) : (
                  <span className="text-sm text-fg-subtle tabular-nums">({versions.length})</span>
                )}
              </div>

              <div className="mt-3">
                {metadataQuery.isPending ? (
                  <div aria-hidden>
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="flex h-10 items-center border-b border-hairline">
                        <Skeleton className="h-4 w-56" />
                      </div>
                    ))}
                  </div>
                ) : metadataQuery.isError ? (
                  <p className="text-sm text-danger">
                    Couldn’t load versions.{' '}
                    {metadataQuery.error instanceof Error ? metadataQuery.error.message : ''}
                  </p>
                ) : versions.length === 0 ? (
                  <p className="text-sm text-fg-muted">No versions yet.</p>
                ) : (
                  <TableShell>
                    <Table>
                      <tbody>
                        {versions.map((v) => {
                          const isCurrent =
                            v.version === currentVersion && !v.deleted && !v.destroyed
                          const busy =
                            restoreMutation.isPending ||
                            deleteVersionMutation.isPending ||
                            undeleteVersionMutation.isPending ||
                            destroyVersionMutation.isPending
                          return (
                            <Tr key={v.version}>
                              <Td className="w-40">
                                <span className="flex items-center gap-2">
                                  <span className="font-mono text-sm tabular-nums">
                                    v{v.version}
                                  </span>
                                  {isCurrent ? <Badge variant="secondary">Current</Badge> : null}
                                  {v.destroyed ? <Badge variant="danger">Destroyed</Badge> : null}
                                  {v.deleted ? <Badge variant="warning">Deleted</Badge> : null}
                                </span>
                              </Td>
                              <Td>
                                <span
                                  className="text-sm text-fg-muted"
                                  title={v.createdTime ?? undefined}
                                >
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
            </div>
          ) : null}
        </section>
      </div>

      {/* Create secret */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New secret</DialogTitle>
            <DialogDescription>
              Writes to <span className="font-mono text-fg">{cleanMount}/data/&lt;path&gt;</span>{' '}
              with CAS 0.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              e.stopPropagation()
              void createForm.handleSubmit()
            }}
            className="flex flex-col gap-4"
          >
            <createForm.Field name="path" validators={{ onChange: newSecretSchema.shape.path }}>
              {(field) => {
                const err = field.state.meta.errors[0]
                return (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="kv-new-secret-path">
                      Path <span className="text-fg-subtle">(relative to {cleanMount}/)</span>
                    </Label>
                    <Input
                      id="kv-new-secret-path"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="payments-api/staging"
                      className="font-mono"
                      autoFocus
                    />
                    {field.state.meta.isTouched && err ? (
                      <p className="text-xs text-danger">{formatFormError(err)}</p>
                    ) : null}
                  </div>
                )
              }}
            </createForm.Field>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label>Key-value pairs</Label>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    setNewRows((prev) => [...prev, { id: nextRowId(), key: '', value: '' }])
                  }
                >
                  <Plus className="size-3" />
                  Add row
                </Button>
              </div>
              <div className="flex max-h-52 flex-col gap-2 overflow-y-auto pr-1">
                {newRows.map((row) => (
                  <div key={row.id} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                    <Input
                      value={row.key}
                      onChange={(e) =>
                        setNewRows((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)),
                        )
                      }
                      placeholder="KEY_NAME"
                      aria-label="New key name"
                      className="h-8 font-mono"
                    />
                    <Input
                      value={row.value}
                      onChange={(e) =>
                        setNewRows((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
                        )
                      }
                      placeholder="value"
                      aria-label="New key value"
                      className="h-8 font-mono"
                    />
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      disabled={newRows.length <= 1}
                      aria-label="Remove row"
                      onClick={() => setNewRows((prev) => prev.filter((r) => r.id !== row.id))}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button variant="ghost" size="sm" onClick={() => setCreateDialogOpen(false)}>
                Cancel
              </Button>
              <createForm.Subscribe selector={(s) => [s.isSubmitting]}>
                {([isSubmitting]) => (
                  <Button type="submit" size="sm" disabled={isSubmitting}>
                    {isSubmitting ? 'Creating…' : 'Create secret'}
                  </Button>
                )}
              </createForm.Subscribe>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete secret */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete secret?</AlertDialogTitle>
            <AlertDialogDescription>
              Deletes{' '}
              <span className="font-mono text-fg">
                {cleanMount}/metadata/{resolvedSecretPath}
              </span>{' '}
              and every version of this secret. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-sm text-fg outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent/40">
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={deletePathMutation.isPending}
              onClick={() => deletePathMutation.mutate()}
            >
              {deletePathMutation.isPending ? 'Deleting…' : 'Delete secret'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Destroy version */}
      <AlertDialog
        open={destroyTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDestroyTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Destroy v{destroyTarget ?? ''}?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently erases version{' '}
              <span className="font-mono text-fg">v{destroyTarget ?? ''}</span> of{' '}
              <span className="font-mono text-fg">
                {cleanMount}/{resolvedSecretPath}
              </span>
              . Destroyed versions can never be read or restored.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-sm text-fg outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent/40">
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={destroyVersionMutation.isPending || destroyTarget === null}
              onClick={() => {
                if (destroyTarget !== null) destroyVersionMutation.mutate(destroyTarget)
              }}
            >
              {destroyVersionMutation.isPending ? 'Destroying…' : 'Destroy version'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageWide>
  )
}
