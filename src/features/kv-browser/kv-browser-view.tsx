import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, PageWide } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import { cn, copyToClipboard, normalizeMountPath, normalizeSubPath } from '@/lib/utils'
import {
  KvCreateSecretDialog,
  KvDeleteSecretDialog,
  type CreateSecretResult,
} from './kv-browser-dialogs'
import {
  joinKvPath,
  nextRowId,
  normalizeKvData,
  parentKvPath,
  parseKvVersions,
  recordToRows,
  rowsToRecord,
  type EditableKvRow,
  type SecretEditorDraft,
} from './kv-browser-types'
import { KvInlineVersions } from './kv-inline-versions'
import { KvSecretEditor } from './kv-secret-editor'
import { KvBreadcrumb, KvTreePane } from './kv-tree-pane'

export interface KvBrowserViewProps {
  mount: string
  path: string
  selectedSecret?: string
  onNavigate: (next: { path: string; secret?: string }) => void
}

export function KvBrowserView({ mount, path, selectedSecret, onNavigate }: KvBrowserViewProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const cleanMount = normalizeMountPath(mount)
  const cleanPath = normalizeSubPath(path)

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<SecretEditorDraft | null>(null)
  const [globalRevealed, setGlobalRevealed] = useState(false)
  const [revealedOverrides, setRevealedOverrides] = useState<Record<string, boolean>>({})
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null)
  const [casConflict, setCasConflict] = useState<string | null>(null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [createDialogOpen, setCreateDialogOpen] = useState(false)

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

  function handleToggleRowReveal(id: string) {
    setRevealedOverrides((prev) => ({ ...prev, [id]: !(prev[id] ?? globalRevealed) }))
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

  async function handleCreateSecret(
    newPath: string,
    newRows: EditableKvRow[],
  ): Promise<CreateSecretResult> {
    const built = rowsToRecord(newRows)
    if (built.error) return { ok: false, message: built.error }
    try {
      await client.writeKvSecret({
        mount: cleanMount,
        path: newPath,
        data: built.record,
        cas: 0,
      })
      const parentDir = parentKvPath(newPath)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(cleanMount, cleanPath) }),
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(cleanMount, parentDir) }),
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(cleanMount, '') }),
      ])
      setCreateDialogOpen(false)
      toast.success(`Created ${cleanMount}/${newPath}`)
      onNavigate({ path: parentDir, secret: newPath })
      return { ok: true }
    } catch (err) {
      if (err instanceof OpenBaoError && err.isCasConflict) {
        return { ok: false, message: `Secret "${newPath}" already exists` }
      }
      return { ok: false, message: err instanceof Error ? err.message : 'Failed to create secret' }
    }
  }

  function openCreateSecretDialog() {
    setCreateDialogOpen(true)
  }

  async function handleReloadSecret() {
    if (!resolvedSecretPath) return
    setCasConflict(null)
    setDraft(null)
    setEditing(false)
    await Promise.all([secretQuery.refetch(), metadataQuery.refetch()])
  }

  function handleToggleGlobalReveal() {
    setGlobalRevealed((v) => !v)
    setRevealedOverrides({})
  }

  const validationError = editing ? tableValidation.error : null
  const versions = useMemo(
    () => parseKvVersions(metadataQuery.data?.versions),
    [metadataQuery.data],
  )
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

      <KvBreadcrumb
        mount={cleanMount}
        path={cleanPath}
        secretPath={resolvedSecretPath}
        onNavigate={handleNavigateFolder}
      />

      <div className="mt-4 grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <KvTreePane
          path={cleanPath}
          entries={entries}
          selectedSecret={selectedSecret}
          secretPath={resolvedSecretPath}
          isPending={listQuery.isPending}
          isError={listQuery.isError}
          error={listQuery.error}
          onRefetch={() => void listQuery.refetch()}
          onNavigate={handleNavigateFolder}
          onSelectSecret={handleSelectSecret}
        />

        <section className="min-w-0">
          <KvSecretEditor
            mount={cleanMount}
            path={cleanPath}
            secretPath={resolvedSecretPath}
            meta={meta}
            versions={versions}
            metadataPending={metadataQuery.isPending}
            secretPending={secretQuery.isPending}
            secretError={secretQuery.isError ? secretQuery.error : null}
            currentVersion={currentVersion}
            editing={editing}
            rows={rows}
            dirty={dirty}
            validationError={validationError}
            casConflict={casConflict}
            globalRevealed={globalRevealed}
            revealedOverrides={revealedOverrides}
            copiedRowId={copiedRowId}
            versionsOpen={versionsOpen}
            savePending={saveMutation.isPending}
            onStartEditing={startEditing}
            onDiscardChanges={handleDiscardChanges}
            onSave={() => saveMutation.mutate()}
            onReloadSecret={() => void handleReloadSecret()}
            onToggleVersions={() => setVersionsOpen((o) => !o)}
            onOpenDelete={() => setDeleteDialogOpen(true)}
            onCopyJson={() => void handleCopyJson()}
            onToggleGlobalReveal={handleToggleGlobalReveal}
            onToggleRowReveal={handleToggleRowReveal}
            onUpdateRow={handleUpdateRow}
            onRemoveRow={handleRemoveRow}
            onAddRow={handleAddRow}
            onCopyRowValue={(row) => void handleCopyRowValue(row)}
            onCreateSecret={openCreateSecretDialog}
          />

          {resolvedSecretPath && versionsOpen ? (
            <KvInlineVersions
              mount={cleanMount}
              secretPath={resolvedSecretPath}
              versions={versions}
              currentVersion={currentVersion}
              pending={metadataQuery.isPending}
              error={metadataQuery.isError ? metadataQuery.error : null}
              onInvalidated={invalidateSecret}
            />
          ) : null}
        </section>
      </div>

      <KvCreateSecretDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        mount={cleanMount}
        path={cleanPath}
        onCreate={handleCreateSecret}
      />

      <KvDeleteSecretDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        mount={cleanMount}
        secretPath={resolvedSecretPath}
        pending={deletePathMutation.isPending}
        onDelete={() => deletePathMutation.mutate()}
      />
    </PageWide>
  )
}
