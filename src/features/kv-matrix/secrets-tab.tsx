import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { EmptyState, TableShell } from '@/components/layout/page'
import { AddEnvPopover } from './add-env-popover'
import { MobileSecretsList } from './mobile-secrets-list'
import { MatrixDesktopTable } from './matrix-desktop-row'
import { SecretsToolbar } from './matrix-toolbar'
import { setStagedCellValue } from './matrix-builder'
import type { SecretsTabProps } from './matrix-table-types'

export function SecretsTab(props: SecretsTabProps) {
  const {
    mount,
    app,
    orderedEnvs,
    visibleEnvs,
    hiddenEnvs,
    setHiddenEnvs,
    allRows,
    displayItems,
    isPending,
    envListError,
    onRetryEnvList,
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
    setRevealAll,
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
    onOpenImport,
    onOpenHistory,
    onOpenCompare,
    onDeleteEnv,
    searchInputRef,
    scrollRef,
    rowVirtualizer,
    gridTemplate,
    minWidth,
    detailRow,
    exportEnv,
    setStaged,
    staged,
    searchValue,
    onSearchValueChange,
  } = props

  const searchDraftLocal = searchValue
  const setSearchDraftLocal = onSearchValueChange

  const scopeSegments = scope ? scope.split('/').filter(Boolean) : []
  const hasFilters = Boolean(
    search.q || (search.diff && search.diff !== 'all') || search.tag || stagedOnly || matchValues,
  )

  const clearFilters = () => {
    setSearchDraftLocal('')
    setStagedOnly(false)
    setMatchValues(false)
    onSearchChange((prev) => ({ ...prev, q: undefined, diff: undefined, tag: undefined }))
  }

  const openDetail = (key: string, focusEnv?: string) => {
    setDetailFocusEnv(focusEnv)
    setDetailKey(detailKey === key ? null : key)
  }

  // Under 640px the matrix becomes a stacked one-env-at-a-time list.
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const update = () => setIsMobile(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  const [mobileEnv, setMobileEnv] = useState('')
  const effectiveMobileEnv =
    orderedEnvs.find((e) => e === mobileEnv) ?? visibleEnvs[0] ?? orderedEnvs[0] ?? ''

  return (
    <div className="space-y-3">
      {/* sub-path breadcrumb (only when scoped into a folder) */}
      {scopeSegments.length > 0 ? (
        <div className="flex items-center">
          <span className="inline-flex items-center gap-1 font-mono text-xs text-fg-muted">
            <button
              type="button"
              className="cursor-pointer rounded-sm px-1 py-0.5 hover:bg-surface-hover hover:text-fg"
              onClick={() => onSearchChange((p) => ({ ...p, path: undefined }))}
              title="Application root"
            >
              ~/
            </button>
            {scopeSegments.map((seg, i) => (
              <span key={i} className="inline-flex items-center">
                <button
                  type="button"
                  className="cursor-pointer rounded-sm px-1 py-0.5 hover:bg-surface-hover hover:text-fg"
                  onClick={() =>
                    onSearchChange((p) => ({
                      ...p,
                      path: scopeSegments.slice(0, i + 1).join('/'),
                    }))
                  }
                >
                  {seg}
                </button>
                <span className="text-fg-subtle">/</span>
              </span>
            ))}
          </span>
        </div>
      ) : null}

      <SecretsToolbar
        orderedEnvs={orderedEnvs}
        visibleEnvs={visibleEnvs}
        hiddenEnvs={hiddenEnvs}
        setHiddenEnvs={setHiddenEnvs}
        allRows={allRows}
        isPending={isPending}
        search={search}
        onSearchChange={onSearchChange}
        searchInputRef={searchInputRef}
        sortDesc={sortDesc}
        setSortDesc={setSortDesc}
        allTags={allTags}
        stagedOnly={stagedOnly}
        setStagedOnly={setStagedOnly}
        matchValues={matchValues}
        setMatchValues={setMatchValues}
        revealAll={revealAll}
        setRevealAll={setRevealAll}
        revealOnHover={revealOnHover}
        setRevealOnHover={setRevealOnHover}
        draftOpen={draftOpen}
        setDraftOpen={setDraftOpen}
        setDraftGenerated={setDraftGenerated}
        setAddEnvOpen={setAddEnvOpen}
        onOpenImport={onOpenImport}
        searchValue={searchDraftLocal}
        onSearchValueChange={setSearchDraftLocal}
        clearFilters={clearFilters}
        hasFilters={hasFilters}
      />

      {envListError ? (
        <div className="flex items-center justify-between gap-3 rounded-md border border-danger/35 bg-danger/10 px-3 py-2.5 text-xs text-danger">
          <span>
            {envListError instanceof Error ? envListError.message : 'Failed to list environments.'}
          </span>
          <Button variant="secondary" size="xs" onClick={onRetryEnvList}>
            Retry
          </Button>
        </div>
      ) : null}

      {orderedEnvs.length === 0 && !isPending ? (
        <TableShell>
          <EmptyState
            icon={<Plus className="size-5" />}
            title="No environments yet"
            description={`Add an environment such as development, staging or production to start managing secrets under ${app}.`}
            action={
              <Popover open={addEnvOpen} onOpenChange={setAddEnvOpen}>
                <PopoverTrigger render={<Button size="sm" />} />
                <PopoverContent align="start" className="w-auto p-3.5">
                  <AddEnvPopover
                    mount={mount}
                    app={app}
                    existingEnvironments={orderedEnvs}
                    secretsByEnv={secretsByEnv}
                    onClose={() => setAddEnvOpen(false)}
                  />
                </PopoverContent>
              </Popover>
            }
            className="border-0"
          />
        </TableShell>
      ) : isMobile ? (
        <MobileSecretsList
          mount={mount}
          app={app}
          env={effectiveMobileEnv}
          environments={orderedEnvs}
          onEnvChange={setMobileEnv}
          items={displayItems}
          isPending={isPending}
          allRowsCount={allRows.length}
          detailKey={detailKey}
          detailRow={detailRow}
          onToggleDetail={openDetail}
          onOpenFolder={(path) => onSearchChange((p) => ({ ...p, path }))}
          onResetFilters={clearFilters}
          revealAll={revealAll}
          revealedCells={revealedCells}
          onToggleReveal={(env, key) =>
            setRevealedCells((prev) => ({
              ...prev,
              [`${env}:${key}`]: !(prev[`${env}:${key}`] ?? revealAll),
            }))
          }
          capabilitiesByEnv={capabilitiesByEnv}
          secretsByEnv={secretsByEnv}
          versionsByEnv={versionsByEnv}
          metadataByEnv={metadataByEnv}
          onStageValue={stageCell}
          onDeleteKey={deleteKeyAcross}
          onViewHistory={onOpenHistory}
          onCloseDetail={() => setDetailKey(null)}
          invalidateEnv={invalidateEnv}
          draftOpen={draftOpen}
          existingKeys={new Set(allRows.map((r) => r.key))}
          scope={scope}
          onDraftCancel={() => setDraftOpen(false)}
          onDraftStage={(scopedKey, value) => {
            setStaged((prev) =>
              setStagedCellValue(
                prev,
                effectiveMobileEnv,
                scopedKey,
                value,
                secretsByEnv[effectiveMobileEnv]?.[scopedKey],
              ),
            )
            setDraftOpen(false)
            toast.success(`Staged ${scopedKey}`)
          }}
        />
      ) : (
        <MatrixDesktopTable
          mount={mount}
          app={app}
          orderedEnvs={orderedEnvs}
          visibleEnvs={visibleEnvs}
          allRows={allRows}
          displayItems={displayItems}
          isPending={isPending}
          scope={scope}
          sortDesc={sortDesc}
          setSortDesc={setSortDesc}
          onSearchChange={onSearchChange}
          stageCell={stageCell}
          revertCell={revertCell}
          deleteKeyAcross={deleteKeyAcross}
          versionsByEnv={versionsByEnv}
          capabilitiesByEnv={capabilitiesByEnv}
          secretsByEnv={secretsByEnv}
          metadataByEnv={metadataByEnv}
          draftOpen={draftOpen}
          setDraftOpen={setDraftOpen}
          draftGenerated={draftGenerated}
          setDraftGenerated={setDraftGenerated}
          editingCell={editingCell}
          setEditingCell={setEditingCell}
          detailKey={detailKey}
          setDetailKey={setDetailKey}
          detailFocusEnv={detailFocusEnv}
          setDetailFocusEnv={setDetailFocusEnv}
          revealAll={revealAll}
          revealOnHover={revealOnHover}
          revealedCells={revealedCells}
          setRevealedCells={setRevealedCells}
          selectedKeys={selectedKeys}
          setSelectedKeys={setSelectedKeys}
          onOpenImport={onOpenImport}
          onOpenHistory={onOpenHistory}
          onOpenCompare={onOpenCompare}
          onDeleteEnv={onDeleteEnv}
          scrollRef={scrollRef}
          rowVirtualizer={rowVirtualizer}
          gridTemplate={gridTemplate}
          minWidth={minWidth}
          detailRow={detailRow}
          exportEnv={exportEnv}
          setStaged={setStaged}
          staged={staged}
          clearFilters={clearFilters}
          invalidateEnv={invalidateEnv}
        />
      )}
    </div>
  )
}
