import type { CSSProperties, Dispatch, RefObject, SetStateAction } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Copy,
  Folder,
  History,
  Link2,
  Plus,
  StickyNote,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { EmptyState, RowActions, TableShell } from '@/components/layout/page'
import type { useVirtualizer } from '@tanstack/react-virtual'
import type { ExportFormat } from '@/lib/env-parser'
import type { KvMetadata } from '@/lib/openbao/schemas'
import type { MatrixSearch } from '@/lib/router-search'
import { cn } from '@/lib/utils'
import type { EnvCapabilities, SecretMatrixRow, StagedChanges } from './matrix-builder'
import { setStagedCellValue } from './matrix-builder'
import type { DisplayItem } from './matrix-table-types'
import { NO_CAPABILITIES } from './matrix-table-types'
import { DraftRow, EnvHeaderCell, MatrixValueCell } from './matrix-value-cell'
import { RowDetailPanel } from './row-detail-panel'

interface MatrixDesktopTableProps {
  mount: string
  app: string
  orderedEnvs: string[]
  visibleEnvs: string[]
  allRows: SecretMatrixRow[]
  displayItems: DisplayItem[]
  isPending: boolean
  scope: string
  sortDesc: boolean
  setSortDesc: Dispatch<SetStateAction<boolean>>
  onSearchChange: (updater: (prev: MatrixSearch) => MatrixSearch) => void
  stageCell: (env: string, key: string, value: string | null) => void
  revertCell: (env: string, key: string) => void
  deleteKeyAcross: (row: SecretMatrixRow) => void
  versionsByEnv: Record<string, number>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  secretsByEnv: Record<string, Record<string, string>>
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  draftOpen: boolean
  setDraftOpen: Dispatch<SetStateAction<boolean>>
  draftGenerated: string | null
  setDraftGenerated: (v: string | null) => void
  editingCell: { key: string; env: string } | null
  setEditingCell: Dispatch<SetStateAction<{ key: string; env: string } | null>>
  detailKey: string | null
  setDetailKey: (k: string | null) => void
  detailFocusEnv: string | undefined
  setDetailFocusEnv: (e: string | undefined) => void
  revealAll: boolean
  revealOnHover: boolean
  revealedCells: Record<string, boolean>
  setRevealedCells: Dispatch<SetStateAction<Record<string, boolean>>>
  selectedKeys: Record<string, boolean>
  setSelectedKeys: Dispatch<SetStateAction<Record<string, boolean>>>
  onOpenImport: () => void
  onOpenHistory: (env: string, version?: number) => void
  onOpenCompare: (from: string, to: string) => void
  onDeleteEnv: (env: string) => void
  scrollRef: RefObject<HTMLDivElement | null>
  rowVirtualizer: ReturnType<typeof useVirtualizer<HTMLDivElement, Element>>
  gridTemplate: string
  minWidth: string
  detailRow: SecretMatrixRow | undefined
  exportEnv: (
    env: string,
    format: ExportFormat,
    mode: 'copy' | 'download',
    keysFilter?: Set<string>,
  ) => Promise<void>
  setStaged: Dispatch<SetStateAction<StagedChanges>>
  staged: StagedChanges
  clearFilters: () => void
  invalidateEnv: (env: string) => Promise<void> | void
}

export function MatrixDesktopTable({
  mount,
  app,
  orderedEnvs,
  visibleEnvs,
  allRows,
  displayItems,
  isPending,
  scope,
  sortDesc,
  setSortDesc,
  onSearchChange,
  stageCell,
  revertCell,
  deleteKeyAcross,
  versionsByEnv,
  capabilitiesByEnv,
  secretsByEnv,
  metadataByEnv,
  draftOpen,
  setDraftOpen,
  draftGenerated,
  setDraftGenerated,
  editingCell,
  setEditingCell,
  detailKey,
  setDetailKey,
  detailFocusEnv,
  setDetailFocusEnv,
  revealAll,
  revealOnHover,
  revealedCells,
  setRevealedCells,
  selectedKeys,
  setSelectedKeys,
  onOpenImport,
  onOpenHistory,
  onOpenCompare,
  onDeleteEnv,
  scrollRef,
  rowVirtualizer,
  gridTemplate,
  minWidth,
  detailRow,
  exportEnv,
  setStaged,
  staged,
  clearFilters,
  invalidateEnv,
}: MatrixDesktopTableProps) {
  const openDetail = (key: string, focusEnv?: string) => {
    setDetailFocusEnv(focusEnv)
    setDetailKey(detailKey === key ? null : key)
  }

  return (
    <TableShell>
      <div ref={scrollRef} className="max-h-[calc(100dvh-15rem)] overflow-auto">
        <div style={{ minWidth }}>
          {/* header */}
          <div
            className="sticky top-0 z-30 grid h-10 border-b border-hairline-strong bg-surface-elevated"
            style={{ gridTemplateColumns: gridTemplate }}
            role="row"
          >
            <div className="sticky left-0 z-40 flex items-center justify-end border-r border-hairline bg-surface-elevated px-2">
              <span className="text-2xs font-medium tabular-nums text-fg-subtle">#</span>
            </div>
            <div className="sticky left-12 z-40 flex items-center border-r border-hairline-strong bg-surface-elevated px-3">
              <button
                type="button"
                onClick={() => setSortDesc((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 text-2xs font-medium tracking-[0.04em] text-fg-muted uppercase transition-colors hover:text-fg"
                title="Toggle key sort"
              >
                Key
                {sortDesc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />}
              </button>
            </div>

            {visibleEnvs.map((env) => (
              <EnvHeaderCell
                key={env}
                env={env}
                version={versionsByEnv[env] ?? 0}
                caps={capabilitiesByEnv[env]}
                stagedCount={Object.keys(staged[env] ?? {}).length}
                draftOpen={draftOpen}
                onCopyEnv={() => void exportEnv(env, 'dotenv', 'copy')}
                onDownloadEnv={() => void exportEnv(env, 'dotenv', 'download')}
                onViewHistory={() => onOpenHistory(env)}
                onCompareWith={(other) => onOpenCompare(env, other)}
                onRename={() => onSearchChange((p) => ({ ...p, tab: 'settings' }))}
                onDeleteEnv={() => onDeleteEnv(env)}
                allEnvs={orderedEnvs}
              />
            ))}
          </div>

          {draftOpen ? (
            <DraftRow
              initialValue={draftGenerated ?? undefined}
              onConsumedInitial={() => setDraftGenerated(null)}
              envs={visibleEnvs}
              capabilitiesByEnv={capabilitiesByEnv}
              existingKeys={new Set(allRows.map((r) => r.key))}
              scope={scope}
              gridTemplate={gridTemplate}
              onCancel={() => setDraftOpen(false)}
              onStage={(key, values) => {
                setStaged((prev) => {
                  let next = prev
                  for (const [env, value] of Object.entries(values)) {
                    next = setStagedCellValue(next, env, key, value, secretsByEnv[env]?.[key])
                  }
                  return next
                })
                setDraftOpen(false)
                toast.success(`Staged ${key}`)
              }}
            />
          ) : null}

          {isPending ? (
            <div aria-busy="true">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="grid h-10 items-center border-b border-hairline px-3"
                  style={{ gridTemplateColumns: gridTemplate }}
                >
                  <div className="col-span-2 flex items-center gap-3">
                    <div className="h-3 w-8 animate-pulse rounded-sm bg-surface-hover" />
                    <div className="h-3 w-44 animate-pulse rounded-sm bg-surface-hover" />
                  </div>
                  {visibleEnvs.map((env) => (
                    <div key={env} className="px-3">
                      <div className="h-3 w-32 animate-pulse rounded-sm bg-surface-hover" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : allRows.length === 0 && orderedEnvs.length > 0 ? (
            <div className="px-4 py-2">
              <EmptyState
                icon={<Plus className="size-5" />}
                title="No secrets yet"
                description="Add your first secret or import a .env file."
                action={
                  <span className="flex gap-2">
                    <Button size="sm" onClick={() => setDraftOpen(true)}>
                      <Plus /> New secret
                    </Button>
                    <Button variant="secondary" size="sm" onClick={onOpenImport}>
                      <Upload /> Import .env
                    </Button>
                  </span>
                }
                className="border-0"
              />
            </div>
          ) : displayItems.length === 0 ? (
            <div className="flex flex-col items-start gap-2 px-6 py-12">
              <p className="text-sm font-medium text-fg">No keys match these filters</p>
              <p className="text-xs text-fg-muted">
                Clear search or switch the filter back to all keys.
              </p>
              <Button variant="secondary" size="sm" onClick={clearFilters}>
                Reset filters
              </Button>
            </div>
          ) : (
            <div className="relative" style={{ height: rowVirtualizer.getTotalSize() }}>
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const item = displayItems[virtualRow.index]
                if (!item) return null
                const index = virtualRow.index
                return (
                  <div
                    key={item.id}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    className="group/row absolute top-0 left-0 w-full"
                    style={{ transform: `translateY(${virtualRow.start}px)` } as CSSProperties}
                  >
                    {item.kind === 'folder' ? (
                      <button
                        type="button"
                        onClick={() => onSearchChange((p) => ({ ...p, path: item.fullPath }))}
                        className="grid h-10 w-full cursor-pointer items-center border-b border-hairline text-left transition-colors hover:bg-row-hover"
                        style={{ gridTemplateColumns: gridTemplate }}
                      >
                        <span className="flex items-center justify-end pr-2 text-2xs text-fg-subtle tabular-nums">
                          {index + 1}
                        </span>
                        <span className="sticky left-12 flex min-w-0 items-center gap-1.5 border-r border-hairline bg-surface px-3 group-hover/row:bg-row-hover">
                          <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
                          <Folder className="size-3.5 shrink-0 text-fg-subtle" />
                          <span className="truncate font-mono text-sm">{item.name}</span>
                        </span>
                        {visibleEnvs.map((env) => (
                          <span
                            key={env}
                            className="flex items-center justify-center border-r border-hairline text-2xs text-fg-subtle tabular-nums last:border-r-0"
                          >
                            {item.folderCount} {item.folderCount === 1 ? 'folder' : 'folders'} ·{' '}
                            {item.keyCount} {item.keyCount === 1 ? 'key' : 'keys'}
                          </span>
                        ))}
                      </button>
                    ) : (
                      <>
                        <div
                          className={cn(
                            'grid h-10 border-b border-hairline transition-colors hover:bg-row-hover',
                            detailKey === item.row.key && 'bg-row-hover',
                          )}
                          style={{ gridTemplateColumns: gridTemplate }}
                          role="row"
                        >
                          <div className="relative flex items-center justify-center border-r border-hairline">
                            <span className="text-2xs text-fg-subtle tabular-nums group-hover/row:opacity-0">
                              {index + 1}
                            </span>
                            <span className="absolute opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
                              <Checkbox
                                checked={Boolean(selectedKeys[item.row.key])}
                                onCheckedChange={(c) =>
                                  setSelectedKeys((prev) => ({
                                    ...prev,
                                    [item.row.key]: Boolean(c),
                                  }))
                                }
                                aria-label={`Select ${item.row.key}`}
                              />
                            </span>
                          </div>

                          <div className="sticky left-12 z-10 flex min-w-0 items-center gap-1.5 border-r border-hairline-strong bg-surface px-3 group-hover/row:bg-row-hover">
                            <button
                              type="button"
                              onClick={() => openDetail(item.row.key)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') openDetail(item.row.key)
                              }}
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                              title={item.row.key}
                            >
                              <span className="truncate font-mono text-sm text-fg">
                                {item.row.key}
                              </span>
                              {item.row.sharedBundle ? (
                                <Tooltip>
                                  <TooltipTrigger
                                    render={<span />}
                                    className="inline-flex shrink-0 cursor-help items-center gap-0.5 rounded-sm border border-hairline bg-surface-elevated px-1 py-px font-mono text-2xs text-fg-subtle"
                                  >
                                    <Link2 className="size-2.5" />
                                    {item.row.sharedBundle}
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {item.row.isInheritedOnly
                                      ? `Inherited from shared/${item.row.sharedBundle}. Edit any cell to create a local app override.`
                                      : `Linked to shared/${item.row.sharedBundle} with local app override(s).`}
                                  </TooltipContent>
                                </Tooltip>
                              ) : null}
                              {item.row.diffStatus === 'differs' ? (
                                <Tooltip>
                                  <TooltipTrigger
                                    render={<span />}
                                    className="inline-flex cursor-help"
                                  >
                                    <span
                                      className="inline-block size-1.5 rounded-full bg-warning"
                                      aria-label="Values differ across environments"
                                    />
                                  </TooltipTrigger>
                                  <TooltipContent>Values differ across environments</TooltipContent>
                                </Tooltip>
                              ) : item.row.diffStatus === 'missing' ? (
                                <Tooltip>
                                  <TooltipTrigger
                                    render={<span />}
                                    className="inline-flex cursor-help"
                                  >
                                    <span
                                      className="inline-block size-1.5 rounded-full bg-danger"
                                      aria-label="Missing in some environments"
                                    />
                                  </TooltipTrigger>
                                  <TooltipContent>Missing in some environments</TooltipContent>
                                </Tooltip>
                              ) : null}
                              {item.row.description || item.row.tags.length > 0 ? (
                                <Tooltip>
                                  <TooltipTrigger
                                    render={<span />}
                                    className="inline-flex cursor-help text-fg-subtle"
                                  >
                                    <StickyNote
                                      className="size-3"
                                      aria-label="Has description or tags"
                                    />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <div className="max-w-xs">
                                      {item.row.description ? <p>{item.row.description}</p> : null}
                                      {item.row.tags.length > 0 ? (
                                        <p className="text-fg-muted">{item.row.tags.join(' · ')}</p>
                                      ) : null}
                                    </div>
                                  </TooltipContent>
                                </Tooltip>
                              ) : null}
                            </button>
                            <RowActions className="absolute top-1/2 right-1 shrink-0 -translate-y-1/2 bg-row px-0.5 group-hover/row:bg-row-hover">
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                title="Copy key name"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(item.row.key)
                                    toast.success('Copied key name')
                                  } catch {
                                    toast.error('Clipboard access denied')
                                  }
                                }}
                              >
                                <Copy />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                title="View history"
                                onClick={() => onOpenHistory(orderedEnvs[0] ?? '')}
                              >
                                <History />
                              </Button>
                            </RowActions>
                          </div>

                          {visibleEnvs.map((env) => {
                            const cell = item.row.cells[env]
                            if (!cell)
                              return <span key={env} className="border-r border-hairline" />
                            const cellKey = `${env}:${item.row.key}`
                            return (
                              <MatrixValueCell
                                key={env}
                                row={item.row}
                                env={env}
                                cell={cell}
                                caps={capabilitiesByEnv[env] ?? NO_CAPABILITIES}
                                isRevealed={revealedCells[cellKey] ?? revealAll}
                                revealOnHover={revealOnHover}
                                isEditing={
                                  editingCell?.key === item.row.key && editingCell.env === env
                                }
                                onToggleReveal={() =>
                                  setRevealedCells((prev) => ({
                                    ...prev,
                                    [cellKey]: !(prev[cellKey] ?? revealAll),
                                  }))
                                }
                                onStartEdit={() => setEditingCell({ key: item.row.key, env })}
                                onCancelEdit={() => setEditingCell(null)}
                                onStage={(v) => stageCell(env, item.row.key, v)}
                                onRevert={() => revertCell(env, item.row.key)}
                                onOpenDetail={() => openDetail(item.row.key, env)}
                              />
                            )
                          })}
                        </div>

                        {detailKey === item.row.key && detailRow ? (
                          <RowDetailPanel
                            mount={mount}
                            app={app}
                            row={detailRow}
                            environments={orderedEnvs}
                            secretsByEnv={secretsByEnv}
                            versionsByEnv={versionsByEnv}
                            metadataByEnv={metadataByEnv}
                            capabilitiesByEnv={capabilitiesByEnv}
                            onStageValue={stageCell}
                            onDeleteKey={deleteKeyAcross}
                            focusEnv={detailFocusEnv}
                            onViewHistory={(env) => onOpenHistory(env)}
                            onClose={() => setDetailKey(null)}
                            invalidateEnv={invalidateEnv}
                          />
                        ) : null}
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </TableShell>
  )
}
