import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowUp,
  Braces,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderTree,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Table2,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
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
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { EnvExportMenu } from '@/features/env-io/env-export-menu'
import { VersionsDrawer } from '@/features/versions/versions-drawer'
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
  rawJson: string
  dirty: boolean
}

type EditorMode = 'table' | 'json'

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
      return { record: {}, error: 'All secret rows must have a non-empty key name.' }
    }
    if (seen.has(trimmedKey)) {
      return { record: {}, error: `Duplicate key "${trimmedKey}" detected.` }
    }
    seen.add(trimmedKey)
    record[trimmedKey] = row.value
  }
  return { record, error: null }
}

function parseRawJsonRecord(raw: string): {
  record: Record<string, string> | null
  error: string | null
} {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { record: null, error: 'JSON root must be an object of key/value pairs.' }
    }
    const record: Record<string, string> = {}
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!key.trim()) {
        return { record: null, error: 'JSON contains an empty key name.' }
      }
      if (val === null || val === undefined) {
        record[key] = ''
      } else if (typeof val === 'string') {
        record[key] = val
      } else {
        record[key] = JSON.stringify(val)
      }
    }
    return { record, error: null }
  } catch (err) {
    return {
      record: null,
      error: err instanceof Error ? err.message : 'Invalid JSON syntax',
    }
  }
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
  const [editorMode, setEditorMode] = useState<EditorMode>('table')
  const [draft, setDraft] = useState<SecretEditorDraft | null>(null)
  const [globalRevealed, setGlobalRevealed] = useState(false)
  const [revealedOverrides, setRevealedOverrides] = useState<Record<string, boolean>>({})
  const [rawJsonUnlockedForPath, setRawJsonUnlockedForPath] = useState<string | null>(null)
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null)
  const [casConflict, setCasConflict] = useState<string | null>(null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [newRows, setNewRows] = useState<EditableKvRow[]>([{ id: 'new-0', key: '', value: '' }])

  const listQuery = useQuery(baoQueries.kvList(client, cleanMount, cleanPath))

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
  const serverJson = useMemo(() => JSON.stringify(serverSecretMap, null, 2), [serverSecretMap])

  const loadedSecretVersion =
    secretQuery.data?.metadata.version ?? metadataQuery.data?.current_version ?? 0

  const syncKey = `${cleanMount}:${resolvedSecretPath}:${secretQuery.dataUpdatedAt}`
  const activeDraft = draft && draft.syncKey === syncKey ? draft : null
  const currentVersion = activeDraft ? activeDraft.baseVersion : loadedSecretVersion
  const rows = activeDraft ? activeDraft.rows : serverRows
  const rawJson = activeDraft ? activeDraft.rawJson : serverJson
  const dirty = activeDraft ? activeDraft.dirty : false
  const rawJsonUnlocked = Boolean(
    resolvedSecretPath && rawJsonUnlockedForPath === resolvedSecretPath,
  )

  function updateDraft(updater: (base: SecretEditorDraft) => SecretEditorDraft) {
    setDraft((prev) => {
      const base: SecretEditorDraft =
        prev && prev.syncKey === syncKey
          ? prev
          : {
              syncKey,
              baseVersion: loadedSecretVersion,
              rows: serverRows,
              rawJson: serverJson,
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

  const jsonValidation = useMemo(() => parseRawJsonRecord(rawJson), [rawJson])
  const tableValidation = useMemo(() => rowsToRecord(rows), [rows])

  const activeSecretsForExport = useMemo(() => {
    if (!dirty) return serverSecretMap
    if (editorMode === 'json' && jsonValidation.record) return jsonValidation.record
    if (editorMode === 'table' && !tableValidation.error) return tableValidation.record
    return serverSecretMap
  }, [dirty, serverSecretMap, editorMode, jsonValidation, tableValidation])

  function handleSelectSecret(fullPath: string) {
    setCasConflict(null)
    setRevealedOverrides({})
    setRawJsonUnlockedForPath(null)
    onNavigate({ path: cleanPath, secret: fullPath })
  }

  function handleNavigateFolder(nextPath: string) {
    setCasConflict(null)
    onNavigate({ path: nextPath })
  }

  function handleSwitchMode(nextMode: string) {
    if (nextMode !== 'table' && nextMode !== 'json') return
    if (nextMode === editorMode) return

    if (nextMode === 'json') {
      const { record, error } = rowsToRecord(rows)
      if (error) {
        toast.error(error)
        return
      }
      const formatted = JSON.stringify(record, null, 2)
      updateDraft((base) => ({ ...base, rawJson: formatted }))
      setEditorMode('json')
    } else {
      const { record, error } = parseRawJsonRecord(rawJson)
      if (!record || error) {
        toast.error(`Fix JSON before switching to table mode: ${error ?? 'Invalid JSON'}`)
        return
      }
      updateDraft((base) => ({ ...base, rows: recordToRows(record) }))
      setEditorMode('table')
    }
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

  function handleDiscardChanges() {
    setDraft(null)
    setCasConflict(null)
  }

  function handleFormatJson() {
    const { record, error } = parseRawJsonRecord(rawJson)
    if (!record || error) {
      toast.error(error ?? 'Invalid JSON')
      return
    }
    const formatted = JSON.stringify(record, null, 2)
    updateDraft((base) => ({ ...base, rawJson: formatted }))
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

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!resolvedSecretPath) throw new Error('No secret selected')
      let payload: Record<string, string>
      if (editorMode === 'json') {
        const parsed = parseRawJsonRecord(rawJson)
        if (!parsed.record || parsed.error) {
          throw new Error(parsed.error ?? 'Invalid JSON')
        }
        payload = parsed.record
      } else {
        const built = rowsToRecord(rows)
        if (built.error) throw new Error(built.error)
        payload = built.record
      }

      return client.writeKvSecret({
        mount: cleanMount,
        path: resolvedSecretPath,
        data: payload,
        cas: currentVersion,
      })
    },
    onSuccess: async (written) => {
      setDraft(null)
      setCasConflict(null)
      await Promise.all([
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
      toast.success(`Saved ${resolvedSecretPath} (v${written.version})`)
    },
    onError: (err) => {
      if (err instanceof OpenBaoError && err.isCasConflict) {
        setCasConflict(
          `CAS conflict at v${currentVersion}: this secret was modified elsewhere. Reload latest before re-applying changes.`,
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
      const parentDir = parentKvPath(deletedPath)
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvList(cleanMount, cleanPath),
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvList(cleanMount, parentDir),
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(cleanMount, deletedPath),
        }),
        queryClient.invalidateQueries({
          queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, deletedPath],
        }),
      ])
      toast.success(`Deleted ${cleanMount}/${deletedPath} and all version metadata`)
      onNavigate({ path: cleanPath })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to delete secret metadata')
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
          toast.error(`Secret "${cleanNewPath}" already exists (CAS 0 rejected)`)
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
    await Promise.all([secretQuery.refetch(), metadataQuery.refetch()])
    toast.success('Reloaded latest secret version')
  }

  const secretLeafName = resolvedSecretPath.split('/').pop() || resolvedSecretPath
  const secretParentName = parentKvPath(resolvedSecretPath) || cleanMount
  const validationError = editorMode === 'json' ? jsonValidation.error : tableValidation.error

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Breadcrumb & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-surface/75 px-5 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => handleNavigateFolder('')}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 font-mono font-semibold transition-colors',
              !cleanPath
                ? 'bg-accent-soft text-accent'
                : 'text-fg-muted hover:bg-surface-elevated hover:text-fg',
            )}
          >
            <FolderTree className="size-3.5" />
            {cleanMount}/
          </button>

          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1
            return (
              <div key={crumb.path} className="flex items-center gap-1">
                <ChevronRight className="size-3.5 text-fg-subtle" />
                <button
                  type="button"
                  onClick={() => handleNavigateFolder(crumb.path)}
                  className={cn(
                    'cursor-pointer rounded-md px-2 py-1 font-mono transition-colors',
                    isLast
                      ? 'bg-surface-elevated font-semibold text-fg'
                      : 'text-fg-muted hover:bg-surface-elevated hover:text-fg',
                  )}
                >
                  {crumb.label}
                </button>
              </div>
            )
          })}
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void listQuery.refetch()}
            disabled={listQuery.isFetching}
            title="Refresh directory listing"
          >
            <RefreshCw className={cn('size-3.5', listQuery.isFetching && 'animate-spin')} />
            Refresh
          </Button>
          <Button size="sm" onClick={openCreateSecretDialog}>
            <Plus className="size-3.5" />
            New Secret
          </Button>
        </div>
      </div>

      {/* Main Split Pane */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[310px_1fr]">
        {/* Left Pane: Folder & Secret Tree */}
        <aside className="flex min-h-0 flex-col border-b border-hairline bg-surface/40 lg:border-r lg:border-b-0">
          <div className="border-b border-hairline p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input
                value={treeSearch}
                onChange={(e) => setTreeSearch(e.target.value)}
                placeholder="Filter folders & secrets…"
                className="h-8 pl-8 font-mono text-xs"
              />
            </div>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-0.5 p-2">
              {cleanPath ? (
                <button
                  type="button"
                  onClick={() => handleNavigateFolder(parentKvPath(cleanPath))}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-fg-muted transition-colors hover:bg-surface-elevated hover:text-fg"
                >
                  <ArrowUp className="size-3.5 text-fg-subtle" />
                  <span className="font-mono">..</span>
                </button>
              ) : null}

              {listQuery.isLoading ? (
                <div className="space-y-1.5 p-1">
                  <Skeleton className="h-8 w-full rounded-lg" />
                  <Skeleton className="h-8 w-full rounded-lg" />
                  <Skeleton className="h-8 w-full rounded-lg" />
                </div>
              ) : listQuery.isError ? (
                <div className="rounded-lg border border-danger/35 bg-danger/10 p-3 text-xs text-danger">
                  {listQuery.error instanceof Error
                    ? listQuery.error.message
                    : 'Unable to list KV path'}
                </div>
              ) : folders.length === 0 && leaves.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-fg-subtle">
                  {entries.length === 0
                    ? 'Empty path. Create a new secret here.'
                    : 'No items match your filter.'}
                </div>
              ) : (
                <>
                  {folders.map((folder) => {
                    const nextPath = joinKvPath(cleanPath, folder)
                    return (
                      <button
                        key={`dir-${folder}`}
                        type="button"
                        onClick={() => handleNavigateFolder(nextPath)}
                        className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-fg-muted transition-colors hover:bg-surface-elevated hover:text-fg"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Folder className="size-3.5 shrink-0 text-info" />
                          <span className="truncate font-mono">{folder}/</span>
                        </span>
                        <ChevronRight className="size-3.5 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                      </button>
                    )
                  })}

                  {leaves.map((leaf) => {
                    const fullPath = joinKvPath(cleanPath, leaf)
                    const isActive = resolvedSecretPath === fullPath || selectedSecret === leaf
                    return (
                      <button
                        key={`leaf-${leaf}`}
                        type="button"
                        onClick={() => handleSelectSecret(fullPath)}
                        className={cn(
                          'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors',
                          isActive
                            ? 'bg-accent-soft text-accent'
                            : 'text-fg hover:bg-surface-elevated',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <KeyRound
                            className={cn(
                              'size-3.5 shrink-0',
                              isActive ? 'text-accent' : 'text-fg-subtle',
                            )}
                          />
                          <span className="truncate font-mono">{leaf}</span>
                        </span>
                      </button>
                    )
                  })}
                </>
              )}
            </div>
          </ScrollArea>

          <div className="flex items-center justify-between border-t border-hairline px-3.5 py-2 font-mono text-[10px] text-fg-subtle">
            <span>
              {folders.length} folder{folders.length === 1 ? '' : 's'}
            </span>
            <span>
              {leaves.length} secret{leaves.length === 1 ? '' : 's'}
            </span>
          </div>
        </aside>

        {/* Right Pane: Secret Inspector & Editor */}
        <section className="flex min-h-0 flex-col overflow-hidden bg-canvas">
          {!resolvedSecretPath ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="mb-3 flex size-12 items-center justify-center rounded-2xl border border-hairline bg-surface text-fg-subtle">
                <KeyRound className="size-5" />
              </div>
              <h2 className="text-sm font-semibold text-fg">Select a secret to inspect or edit</h2>
              <p className="mt-1 max-w-sm text-xs text-fg-muted">
                Choose a secret leaf from{' '}
                <code className="font-mono">
                  {cleanMount}/{cleanPath}
                </code>{' '}
                to view versions, export payloads, or edit with CAS protection.
              </p>
              <Button
                size="sm"
                variant="secondary"
                className="mt-4"
                onClick={openCreateSecretDialog}
              >
                <Plus className="size-3.5" />
                Create Secret in {cleanPath ? `${cleanPath}/` : `${cleanMount}/`}
              </Button>
            </div>
          ) : secretQuery.isLoading ? (
            <div className="space-y-4 p-6">
              <Skeleton className="h-10 w-2/3 rounded-xl" />
              <Skeleton className="h-64 w-full rounded-xl" />
            </div>
          ) : secretQuery.isError ? (
            <div className="p-6">
              <div className="rounded-xl border border-danger/35 bg-danger/10 p-4 text-xs text-danger">
                <div className="font-semibold">
                  Failed to read{' '}
                  <code className="font-mono">
                    {cleanMount}/{resolvedSecretPath}
                  </code>
                </div>
                <p className="mt-1">
                  {secretQuery.error instanceof Error
                    ? secretQuery.error.message
                    : 'Secret may be deleted, destroyed, or inaccessible.'}
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <Button size="xs" variant="secondary" onClick={() => setVersionsOpen(true)}>
                    <History className="size-3" />
                    Inspect Versions
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => void handleReloadSecret()}>
                    Retry
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Secret Header & Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-surface/50 px-5 py-3.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-mono text-sm font-semibold text-fg">
                      {cleanMount}/{resolvedSecretPath}
                    </h2>
                    <Badge variant="default" className="font-mono">
                      v{currentVersion}
                    </Badge>
                    {metadataQuery.data?.cas_required ? (
                      <Badge variant="info">CAS required</Badge>
                    ) : null}
                    {dirty ? <Badge variant="warning">Unsaved changes</Badge> : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-fg-subtle">
                    <span>
                      Updated{' '}
                      {formatRelativeTime(
                        metadataQuery.data?.updated_time ?? secretQuery.data?.metadata.created_time,
                      )}
                    </span>
                    <span>·</span>
                    <span className="font-mono">
                      {Object.keys(activeSecretsForExport).length} keys
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => setVersionsOpen(true)}>
                    <History className="size-3.5 text-info" />
                    Versions
                  </Button>

                  <EnvExportMenu
                    env={secretLeafName}
                    appName={secretParentName}
                    secrets={activeSecretsForExport}
                    size="sm"
                  />

                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setDeleteDialogOpen(true)}
                    title="Delete entire secret metadata & all versions"
                  >
                    <Trash2 className="size-3.5" />
                    Delete Path
                  </Button>
                </div>
              </div>

              {/* Editor Body */}
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-5">
                {casConflict ? (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      <span>{casConflict}</span>
                    </div>
                    <Button size="xs" variant="secondary" onClick={() => void handleReloadSecret()}>
                      <RefreshCw className="size-3" />
                      Reload Latest
                    </Button>
                  </div>
                ) : null}

                <Tabs
                  value={editorMode}
                  onValueChange={handleSwitchMode}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <TabsList>
                      <TabsTrigger value="table">
                        <Table2 className="size-3.5" />
                        Key-Value Table
                      </TabsTrigger>
                      <TabsTrigger value="json">
                        <Braces className="size-3.5" />
                        Raw JSON
                      </TabsTrigger>
                    </TabsList>

                    <div className="flex flex-wrap items-center gap-3">
                      {editorMode === 'table' ? (
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted select-none">
                          <Switch
                            size="sm"
                            checked={globalRevealed}
                            onCheckedChange={(checked) => {
                              setGlobalRevealed(Boolean(checked))
                              setRevealedOverrides({})
                            }}
                          />
                          {globalRevealed ? (
                            <Eye className="size-3.5 text-accent" />
                          ) : (
                            <EyeOff className="size-3.5 text-fg-subtle" />
                          )}
                          <span>Reveal all</span>
                        </label>
                      ) : rawJsonUnlocked ? (
                        <Button size="xs" variant="outline" onClick={handleFormatJson}>
                          Format JSON
                        </Button>
                      ) : null}

                      {dirty ? (
                        <Button size="sm" variant="ghost" onClick={handleDiscardChanges}>
                          <RotateCcw className="size-3.5" />
                          Discard
                        </Button>
                      ) : null}

                      <Button
                        size="sm"
                        disabled={!dirty || Boolean(validationError) || saveMutation.isPending}
                        onClick={() => saveMutation.mutate()}
                      >
                        <Save className="size-3.5" />
                        {saveMutation.isPending ? 'Saving…' : `Save (CAS v${currentVersion})`}
                      </Button>
                    </div>
                  </div>

                  {/* Table Editor */}
                  <TabsContent
                    value="table"
                    className="flex min-h-0 flex-1 flex-col overflow-hidden"
                  >
                    {tableValidation.error ? (
                      <div className="mb-3 flex items-center gap-2 rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>{tableValidation.error}</span>
                      </div>
                    ) : null}

                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-hairline bg-surface/40">
                      <div className="grid grid-cols-[minmax(180px,0.9fr)_1.4fr_auto] gap-3 border-b border-hairline bg-surface-elevated/60 px-3.5 py-2 text-[11px] font-semibold tracking-wide text-fg-muted uppercase">
                        <div>Key</div>
                        <div>Value</div>
                        <div className="w-20 text-right">Actions</div>
                      </div>

                      <ScrollArea className="min-h-0 flex-1">
                        {rows.length === 0 ? (
                          <div className="px-4 py-10 text-center text-xs text-fg-muted">
                            This secret has no keys. Add a key below to populate it.
                          </div>
                        ) : (
                          <div className="divide-y divide-hairline/60">
                            {rows.map((row) => {
                              const isRowRevealed = revealedOverrides[row.id] ?? globalRevealed
                              const isMultiline = row.value.includes('\n')
                              return (
                                <div
                                  key={row.id}
                                  className="grid grid-cols-[minmax(180px,0.9fr)_1.4fr_auto] items-start gap-3 px-3.5 py-2.5"
                                >
                                  <Input
                                    value={row.key}
                                    onChange={(e) => handleUpdateRow(row.id, 'key', e.target.value)}
                                    placeholder="SECRET_KEY"
                                    className="h-8.5 font-mono text-xs"
                                  />

                                  {isMultiline && isRowRevealed ? (
                                    <Textarea
                                      value={row.value}
                                      onChange={(e) =>
                                        handleUpdateRow(row.id, 'value', e.target.value)
                                      }
                                      className="min-h-[72px] font-mono text-xs"
                                    />
                                  ) : isMultiline && !isRowRevealed ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRevealedOverrides((prev) => ({
                                          ...prev,
                                          [row.id]: true,
                                        }))
                                      }
                                      className="flex h-8.5 w-full cursor-pointer items-center justify-between rounded-lg border border-hairline bg-canvas/80 px-3 font-mono text-xs text-fg-muted hover:border-hairline-strong"
                                      title="Reveal multiline secret before editing"
                                    >
                                      <span>••••••••••••••• (multiline)</span>
                                      <span className="text-[10px] text-accent">Reveal</span>
                                    </button>
                                  ) : (
                                    <Input
                                      type={isRowRevealed ? 'text' : 'password'}
                                      value={row.value}
                                      onChange={(e) =>
                                        handleUpdateRow(row.id, 'value', e.target.value)
                                      }
                                      placeholder="value"
                                      className="h-8.5 font-mono text-xs"
                                    />
                                  )}

                                  <div className="flex w-20 items-center justify-end gap-1 pt-0.5">
                                    <Button
                                      size="icon-sm"
                                      variant="ghost"
                                      onClick={() =>
                                        setRevealedOverrides((prev) => ({
                                          ...prev,
                                          [row.id]: !(prev[row.id] ?? globalRevealed),
                                        }))
                                      }
                                      title={isRowRevealed ? 'Mask value' : 'Reveal value'}
                                    >
                                      {isRowRevealed ? (
                                        <EyeOff className="size-3.5" />
                                      ) : (
                                        <Eye className="size-3.5" />
                                      )}
                                    </Button>
                                    <Button
                                      size="icon-sm"
                                      variant="ghost"
                                      onClick={() => void handleCopyRowValue(row)}
                                      title="Copy value"
                                    >
                                      {copiedRowId === row.id ? (
                                        <Check className="size-3.5 text-success" />
                                      ) : (
                                        <Copy className="size-3.5" />
                                      )}
                                    </Button>
                                    <Button
                                      size="icon-sm"
                                      variant="ghost"
                                      onClick={() => handleRemoveRow(row.id)}
                                      title="Remove key"
                                      className="hover:text-danger"
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </ScrollArea>

                      <div className="border-t border-hairline bg-surface-elevated/35 px-3.5 py-2.5">
                        <Button size="xs" variant="secondary" onClick={handleAddRow}>
                          <Plus className="size-3.5" />
                          Add Key
                        </Button>
                      </div>
                    </div>
                  </TabsContent>

                  {/* Raw JSON Editor */}
                  <TabsContent
                    value="json"
                    className="flex min-h-0 flex-1 flex-col overflow-hidden"
                  >
                    {!rawJsonUnlocked ? (
                      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-hairline bg-canvas/50 p-8 text-center">
                        <EyeOff className="mb-2.5 size-6 text-fg-subtle" />
                        <p className="text-sm font-medium text-fg">
                          Raw JSON payload is masked by default
                        </p>
                        <p className="mt-1 max-w-sm text-xs text-fg-muted">
                          Reveal raw JSON to inspect or edit all key-value pairs for{' '}
                          <code className="font-mono text-fg">{resolvedSecretPath}</code>.
                        </p>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="mt-4"
                          onClick={() => setRawJsonUnlockedForPath(resolvedSecretPath)}
                        >
                          <Eye className="size-3.5" />
                          Reveal &amp; Edit Raw JSON
                        </Button>
                      </div>
                    ) : (
                      <>
                        {jsonValidation.error ? (
                          <div className="mb-3 flex items-center gap-2 rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 font-mono text-xs text-danger">
                            <AlertTriangle className="size-3.5 shrink-0" />
                            <span>{jsonValidation.error}</span>
                          </div>
                        ) : null}

                        <Textarea
                          value={rawJson}
                          onChange={(e) => {
                            const val = e.target.value
                            updateDraft((base) => ({
                              ...base,
                              rawJson: val,
                              dirty: true,
                            }))
                          }}
                          spellCheck={false}
                          className="min-h-[320px] flex-1 resize-none font-mono text-xs leading-relaxed"
                        />
                      </>
                    )}
                  </TabsContent>
                </Tabs>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Versions Drawer */}
      <VersionsDrawer
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        mount={cleanMount}
        path={resolvedSecretPath}
      />

      {/* Create New Secret Path Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create New KV v2 Secret</DialogTitle>
            <DialogDescription className="font-mono text-[11px]">
              Writes to <code className="font-mono">{cleanMount}/data/&lt;path&gt;</code> with CAS 0
              (fails safely if path already exists).
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              e.stopPropagation()
              void createForm.handleSubmit()
            }}
            className="space-y-4"
          >
            <createForm.Field name="path" validators={{ onChange: newSecretSchema.shape.path }}>
              {(field) => {
                const err = field.state.meta.errors[0]
                return (
                  <div className="space-y-1.5">
                    <Label htmlFor="kv-new-secret-path">
                      Secret Path (relative to {cleanMount}/)
                    </Label>
                    <Input
                      id="kv-new-secret-path"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="payments-api/staging"
                      className="font-mono text-xs"
                      autoFocus
                    />
                    {field.state.meta.isTouched && err ? (
                      <p className="text-[11px] text-danger">{formatFormError(err)}</p>
                    ) : null}
                  </div>
                )
              }}
            </createForm.Field>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Initial Key-Value Pairs</Label>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    setNewRows((prev) => [...prev, { id: nextRowId(), key: '', value: '' }])
                  }
                >
                  <Plus className="size-3" />
                  Add Row
                </Button>
              </div>
              <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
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
                      className="h-8 font-mono text-xs"
                    />
                    <Input
                      value={row.value}
                      onChange={(e) =>
                        setNewRows((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
                        )
                      }
                      placeholder="secret value"
                      className="h-8 font-mono text-xs"
                    />
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      disabled={newRows.length <= 1}
                      onClick={() => setNewRows((prev) => prev.filter((r) => r.id !== row.id))}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setCreateDialogOpen(false)}>
                Cancel
              </Button>
              <createForm.Subscribe selector={(s) => [s.isSubmitting]}>
                {([isSubmitting]) => (
                  <Button type="submit" size="sm" disabled={isSubmitting}>
                    <Plus className="size-3.5" />
                    {isSubmitting ? 'Creating…' : 'Create Secret'}
                  </Button>
                )}
              </createForm.Subscribe>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Secret Metadata Confirmation */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-danger">
              <Trash2 className="size-4" />
              Delete Secret Path &amp; All Versions?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This sends{' '}
              <code className="font-mono">
                DELETE {cleanMount}/metadata/{resolvedSecretPath}
              </code>{' '}
              and permanently removes the secret, its custom metadata, and{' '}
              <strong className="text-fg">every historical version</strong>. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-xs font-medium text-fg hover:bg-surface-elevated">
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={deletePathMutation.isPending}
              onClick={() => deletePathMutation.mutate()}
            >
              <Trash2 className="size-3.5" />
              {deletePathMutation.isPending ? 'Deleting…' : 'Delete Permanently'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
