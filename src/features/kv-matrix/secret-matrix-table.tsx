import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQueryClient } from '@tanstack/react-query'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { useVirtualizer } from '@tanstack/react-virtual'
import { toast } from 'sonner'
import { Tabs } from '@/components/ui/tabs'
import { PageTabsList, PageTabsPanel, PageTabsTrigger, PageWide } from '@/components/layout/page'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { EnvImportDialog } from '@/features/env-io/env-import-dialog'
import { baoQueryKeys } from '@/lib/openbao/queries'
import type { MatrixSearch } from '@/lib/router-search'
import { BulkBar } from './bulk-bar'
import { buildEnvSubPath, countStagedChanges, type StagedChanges } from './matrix-builder'
import { MatrixDialogs } from './matrix-dialogs'
import { MatrixTabPanels } from './matrix-tab-panels'
import { MatrixWorkspaceHeader } from './matrix-workspace-header'
import {
  TABS,
  type DisplayItem,
  type KvMatrixWorkspaceProps,
  type MatrixTab,
} from './matrix-table-types'
import { SecretsTab } from './secrets-tab'
import { SharedConsumersStrip } from './shared-links-popover'
import { StagedChangesDock } from './staged-changes-dock'
import { useKvMatrixData } from './use-kv-matrix-data'
import { useKvMatrixStaging } from './use-kv-matrix-staging'

export type { KvMatrixWorkspaceProps }

export function KvMatrixWorkspace({
  mount,
  app,
  displayName,
  kind = 'app',
  search,
  onSearchChange,
}: KvMatrixWorkspaceProps) {
  const isSharedWorkspace = kind === 'shared'
  const titleLabel = displayName ?? app
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const tab: MatrixTab = search.tab ?? 'secrets'

  const [staged, setStaged] = useState<StagedChanges>({})
  const [reviewOpen, setReviewOpen] = useState(false)
  const [revealAll, setRevealAll] = useState(false)
  const [revealOnHover, setRevealOnHover] = useState(false)
  const [revealedCells, setRevealedCells] = useState<Record<string, boolean>>({})
  const [editingCell, setEditingCell] = useState<{ key: string; env: string } | null>(null)
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [detailFocusEnv, setDetailFocusEnv] = useState<string | undefined>(undefined)
  const [draftOpen, setDraftOpen] = useState(false)
  const [draftGenerated, setDraftGenerated] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [addEnvOpen, setAddEnvOpen] = useState(false)
  const [deleteAppOpen, setDeleteAppOpen] = useState(false)
  const [envToDelete, setEnvToDelete] = useState<string | null>(null)
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({})
  const [hiddenEnvs, setHiddenEnvs] = useState<Record<string, boolean>>({})
  const [stagedOnly, setStagedOnly] = useState(false)
  const [matchValues, setMatchValues] = useState(false)
  const [sortDesc, setSortDesc] = useState(false)
  const [histEnv, setHistEnv] = useState<string | undefined>(search.histEnv)

  const [searchDraft, setSearchDraft] = useState(search.q ?? '')
  const [debouncedQuery] = useDebouncedValue(searchDraft, { wait: 160 })
  useEffect(() => {
    const incoming = search.q ?? ''
    setSearchDraft((prev) => (prev === incoming ? prev : incoming))
  }, [search.q])
  useEffect(() => {
    const normalized = debouncedQuery.trim() || undefined
    if (normalized !== search.q) {
      onSearchChange((prev) => (prev.q === normalized ? prev : { ...prev, q: normalized }))
    }
  }, [debouncedQuery, search.q, onSearchChange])

  useEffect(() => {
    setStaged({})
    setReviewOpen(false)
    setRevealAll(false)
    setRevealedCells({})
    setEditingCell(null)
    setDetailKey(null)
    setDraftOpen(false)
    setHiddenEnvs({})
    setSelectedKeys({})
  }, [mount, app])

  useEffect(() => {
    if (search.histEnv) setHistEnv(search.histEnv)
  }, [search.histEnv])

  useEffect(() => {
    if (search.drawer === 'metadata' && search.key) setDetailKey(search.key)
  }, [search.drawer, search.key])

  const {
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
    secretsFetching,
    metadataFetching,
  } = useKvMatrixData({ mount, app, staged, isSharedWorkspace })

  const visibleEnvs = orderedEnvs.filter((e) => !hiddenEnvs[e])
  const stagedSummary = useMemo(() => countStagedChanges(staged), [staged])

  // Guard against accidental route changes or tab closes while staged CAS edits are uncommitted.
  const navBlocker = useBlocker({
    shouldBlockFn: () => stagedSummary.totalEdits > 0,
    withResolver: true,
    enableBeforeUnload: () => stagedSummary.totalEdits > 0,
  })

  const keyDescriptions = useMemo(() => {
    const map: Record<string, string> = {}
    for (const r of allRows) {
      if (r.description.trim()) map[r.key] = r.description
    }
    return map
  }, [allRows])

  const allTags = useMemo(() => {
    const set = new Set<string>()
    for (const r of allRows) for (const t of r.tags) set.add(t)
    return [...set].sort()
  }, [allRows])

  // -------------------------------------------------------------- navigation helpers
  const setTab = useCallback(
    (next: MatrixTab, extra?: Partial<MatrixSearch>) => {
      onSearchChange((prev) => ({ ...prev, tab: next, histEnv: undefined, ...extra }))
    },
    [onSearchChange],
  )
  const scope = search.path ?? ''
  const goHistory = useCallback(
    (env: string, version?: number) => {
      setHistEnv(env)
      setTab('history', {
        histEnv: env,
        ...(version ? { vA: version > 1 ? version - 1 : version, vB: version } : {}),
      })
    },
    [setTab],
  )

  const {
    stageCell,
    revertCell,
    discardEnv,
    invalidateEnv,
    onEnvCommitted,
    reloadLatest,
    refreshAll,
    exportEnv,
    deleteKeyAcross,
  } = useKvMatrixStaging({
    mount,
    app,
    orderedEnvs,
    secretsByEnv,
    capabilitiesByEnv,
    allRows,
    setStaged,
  })

  // -------------------------------------------------------------- hotkeys
  useHotkey('/', () => {
    searchInputRef.current?.focus()
    searchInputRef.current?.select()
  })
  useHotkey('Mod+Shift+R', () => {
    setRevealAll((v) => !v)
    setRevealedCells({})
  })
  useHotkey('Mod+N', () => {
    if (tab === 'secrets' && visibleEnvs.length > 0) setDraftOpen(true)
  })
  useHotkey('Mod+I', () => setImportOpen(true))
  useHotkey('Mod+S', (e) => {
    e.preventDefault()
    if (stagedSummary.totalEdits > 0) setReviewOpen(true)
    else toast.info('No staged changes to commit')
  })

  // -------------------------------------------------------------- filtering / display rows
  const filteredRows = useMemo(() => {
    const q = (search.q ?? '').trim().toLowerCase()
    const searchValues = matchValues || revealAll || Object.values(revealedCells).some(Boolean)
    const out = allRows.filter((row) => {
      if (scope) {
        if (!row.key.startsWith(`${scope}/`)) return false
      }
      if (search.diff === 'differs' && row.diffStatus !== 'differs') return false
      if (search.diff === 'missing' && row.diffStatus !== 'missing') return false
      if (search.tag && !row.tags.includes(search.tag)) return false
      if (stagedOnly && !orderedEnvs.some((env) => row.cells[env]?.isDirty)) return false
      if (!q) return true
      if (row.key.toLowerCase().includes(q)) return true
      if (row.description.toLowerCase().includes(q)) return true
      if (row.sharedBundle?.toLowerCase().includes(q)) return true
      if (row.tags.some((t) => t.toLowerCase().includes(q))) return true
      if (searchValues) {
        for (const env of orderedEnvs) {
          if (row.cells[env]?.effectiveValue?.toLowerCase().includes(q)) return true
        }
      }
      return false
    })
    const sorted = [...out].sort((a, b) =>
      sortDesc ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key),
    )
    return sorted
  }, [
    allRows,
    scope,
    search.diff,
    search.tag,
    search.q,
    stagedOnly,
    matchValues,
    orderedEnvs,
    sortDesc,
    revealAll,
    revealedCells,
  ])

  const displayItems = useMemo<DisplayItem[]>(() => {
    const prefix = scope ? `${scope}/` : ''
    const folders = new Map<string, { keys: number; subs: Set<string> }>()
    const items: DisplayItem[] = []
    for (const row of filteredRows) {
      const local = prefix ? row.key.slice(prefix.length) : row.key
      const slash = local.indexOf('/')
      if (slash > 0) {
        const name = local.slice(0, slash)
        const rest = local.slice(slash + 1)
        const entry = folders.get(name) ?? { keys: 0, subs: new Set<string>() }
        entry.keys += 1
        const subSlash = rest.indexOf('/')
        entry.subs.add(subSlash > 0 ? rest.slice(0, subSlash) : rest)
        folders.set(name, entry)
      } else {
        items.push({ kind: 'key', id: row.key, row })
      }
    }
    for (const [name, entry] of folders) {
      items.push({
        kind: 'folder',
        id: `folder:${prefix}${name}`,
        name,
        fullPath: `${prefix}${name}`,
        keyCount: entry.keys,
        folderCount: entry.subs.size,
      })
    }
    items.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
      const an = a.kind === 'folder' ? a.name : a.row.key
      const bn = b.kind === 'folder' ? b.name : b.row.key
      return sortDesc ? bn.localeCompare(an) : an.localeCompare(bn)
    })
    return items
  }, [filteredRows, scope, sortDesc])

  const selectedKeyList = Object.keys(selectedKeys).filter((k) => selectedKeys[k])
  const detailRow = detailKey ? allRows.find((r) => r.key === detailKey) : undefined

  const rowVirtualizer = useVirtualizer({
    count: displayItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 40,
    overscan: 12,
  })

  const gridTemplate = `48px var(--key-col) repeat(${visibleEnvs.length}, minmax(220px, 1fr))`
  const minWidth = `calc(var(--key-col) + ${48 + visibleEnvs.length * 220}px)`

  const deleteApplication = async () => {
    for (const env of orderedEnvs) {
      await client.deleteKvMetadata(mount, buildEnvSubPath(app, env))
    }
    await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
    toast.success(`Deleted ${app}`)
    setDeleteAppOpen(false)
    void navigate({ to: '/' })
  }

  const deleteEnvConfirmed = async () => {
    if (!envToDelete) return
    await client.deleteKvMetadata(mount, buildEnvSubPath(app, envToDelete))
    await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
    toast.success(`Deleted ${envToDelete}`)
    setEnvToDelete(null)
  }

  return (
    <TooltipProvider delay={250}>
      <PageWide className="pb-24">
        <MatrixWorkspaceHeader
          mount={mount}
          app={app}
          titleLabel={titleLabel}
          isSharedWorkspace={isSharedWorkspace}
          appMetadata={appMetadata}
          orderedEnvs={orderedEnvs}
          linkedSharedBundles={linkedSharedBundles}
          search={search}
          metadataByEnv={metadataByEnv}
          capabilitiesByEnv={capabilitiesByEnv}
          sharedSecretsByBundle={sharedSecretsByBundle}
          secretsByEnv={secretsByEnv}
          mergedSharedFlatByEnv={mergedSharedFlatByEnv}
          keyDescriptions={keyDescriptions}
          secretsFetching={secretsFetching}
          metadataFetching={metadataFetching}
          invalidateEnv={invalidateEnv}
          setStaged={setStaged}
          setImportOpen={setImportOpen}
          setAddEnvOpen={setAddEnvOpen}
          refreshAll={refreshAll}
          setDeleteAppOpen={setDeleteAppOpen}
        />

        <Tabs value={tab} onValueChange={(v) => v && setTab(v as MatrixTab)}>
          <PageTabsList>
            {TABS.map((t) => (
              <PageTabsTrigger key={t.value} value={t.value}>
                {t.label}
              </PageTabsTrigger>
            ))}
          </PageTabsList>

          <PageTabsPanel value="secrets">
            {isSharedWorkspace ? (
              <SharedConsumersStrip
                mount={mount}
                bundle={titleLabel}
                environments={orderedEnvs}
                bundleSecretsByEnv={secretsByEnv}
              />
            ) : null}
            <SecretsTab
              {...{
                mount,
                app,
                orderedEnvs,
                visibleEnvs,
                hiddenEnvs,
                setHiddenEnvs,
                allRows,
                filteredRows,
                displayItems,
                isPending,
                envListError: envListQuery.isError ? envListQuery.error : null,
                onRetryEnvList: () => void envListQuery.refetch(),
                search,
                onSearchChange,
                scope,
                sortDesc,
                setSortDesc,
                allTags,
                stagedOnly,
                setStagedOnly,
                matchValues,
                setMatchValues,
                revealAll,
                setRevealAll: (v: boolean) => {
                  setRevealAll(v)
                  setRevealedCells({})
                },
                revealOnHover,
                setRevealOnHover,
                revealedCells,
                setRevealedCells,
                editingCell,
                setEditingCell,
                detailKey,
                setDetailKey,
                detailFocusEnv,
                setDetailFocusEnv,
                draftOpen,
                setDraftOpen,
                draftGenerated,
                setDraftGenerated,
                addEnvOpen,
                setAddEnvOpen,
                selectedKeys,
                setSelectedKeys,
                stageCell,
                revertCell,
                deleteKeyAcross,
                versionsByEnv,
                capabilitiesByEnv,
                secretsByEnv,
                metadataByEnv,
                invalidateEnv,
                onOpenImport: () => setImportOpen(true),
                onOpenHistory: goHistory,
                onOpenCompare: (from: string, to: string) => setTab('compare', { from, to }),
                onDeleteEnv: setEnvToDelete,
                searchInputRef,
                scrollRef,
                rowVirtualizer,
                gridTemplate,
                minWidth,
                detailRow,
                exportEnv,
                setStaged,
                staged,
                searchValue: searchDraft,
                onSearchValueChange: setSearchDraft,
              }}
            />
          </PageTabsPanel>

          <MatrixTabPanels
            mount={mount}
            app={app}
            orderedEnvs={orderedEnvs}
            secretsByEnv={secretsByEnv}
            versionsByEnv={versionsByEnv}
            capabilitiesByEnv={capabilitiesByEnv}
            metadataByEnv={metadataByEnv}
            appMetadata={appMetadata}
            histEnv={histEnv}
            setHistEnv={setHistEnv}
            search={search}
            onSearchChange={onSearchChange}
            isPending={isPending}
            allRows={allRows}
            setTab={setTab}
            setSearchDraft={setSearchDraft}
            setEditingCell={setEditingCell}
            setDetailKey={setDetailKey}
            setStaged={setStaged}
            onAppDeleted={() => void navigate({ to: '/' })}
            goHistory={goHistory}
          />
        </Tabs>

        <StagedChangesDock
          mount={mount}
          app={app}
          staged={staged}
          secretsByEnv={secretsByEnv}
          versionsByEnv={versionsByEnv}
          reviewOpen={reviewOpen}
          onReviewOpenChange={setReviewOpen}
          onDiscardAll={() => {
            setStaged({})
            toast.info('Discarded all staged changes')
          }}
          onDiscardEnv={discardEnv}
          onRemoveStagedKey={revertCell}
          onEnvCommitted={onEnvCommitted}
          onReloadLatest={reloadLatest}
        />

        <BulkBar
          aboveDock={countStagedChanges(staged).totalEdits > 0}
          selected={selectedKeyList}
          visibleEnvs={visibleEnvs}
          capabilitiesByEnv={capabilitiesByEnv}
          allRows={allRows}
          onClear={() => setSelectedKeys({})}
          onDeleteFromEnv={(env) => {
            for (const key of selectedKeyList) stageCell(env, key, null)
            toast.info(`Staged deletion of ${selectedKeyList.length} keys in ${env}`)
            setSelectedKeys({})
          }}
          onExport={(env) => void exportEnv(env, 'dotenv', 'download', new Set(selectedKeyList))}
          onMove={(env, targetPath) => {
            for (const key of selectedKeyList) {
              const value = allRows.find((r) => r.key === key)?.cells[env]?.effectiveValue
              if (value !== undefined) stageCell(env, `${targetPath}/${key}`, value)
              stageCell(env, key, null)
            }
            setSelectedKeys({})
          }}
        />

        <EnvImportDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          mount={mount}
          app={app}
          environments={orderedEnvs}
          secretsByEnv={secretsByEnv}
          versionsByEnv={versionsByEnv}
          capabilitiesByEnv={capabilitiesByEnv}
          defaultEnv={
            search.env ?? orderedEnvs.find((e) => capabilitiesByEnv[e]?.canWrite) ?? orderedEnvs[0]
          }
        />

        <MatrixDialogs
          mount={mount}
          app={app}
          deleteAppOpen={deleteAppOpen}
          setDeleteAppOpen={setDeleteAppOpen}
          onDeleteApplication={deleteApplication}
          envToDelete={envToDelete}
          setEnvToDelete={setEnvToDelete}
          onDeleteEnvConfirmed={deleteEnvConfirmed}
          navBlocker={navBlocker}
          stagedSummary={stagedSummary}
          onDiscardStaged={() => setStaged({})}
        />
      </PageWide>
    </TooltipProvider>
  )
}
