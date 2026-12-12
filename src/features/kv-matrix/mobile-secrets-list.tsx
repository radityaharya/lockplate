import { useState, type ReactNode } from 'react'
import { Eye, EyeOff, Folder, Lock, StickyNote } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { EnvSegmented, TableShell } from '@/components/layout/page'
import type { KvMetadata } from '@/lib/openbao/schemas'
import type { EnvCapabilities, SecretMatrixRow } from './matrix-builder'
import type { DisplayItem } from './matrix-table-types'
import { MASK } from './matrix-table-types'
import { LegendPopover } from './bulk-bar'
import { RowDetailPanel } from './row-detail-panel'

export function MobileDraftRow({
  env,
  existingKeys,
  scope,
  onCancel,
  onStage,
}: {
  env: string
  existingKeys: Set<string>
  scope: string
  onCancel: () => void
  onStage: (scopedKey: string, value: string) => void
}) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    const trimmed = key.trim()
    const scopedKey = scope ? `${scope}/${trimmed}` : trimmed
    if (!trimmed) return setError('Enter a key name.')
    if (/\s/.test(trimmed)) return setError('Key names cannot contain spaces.')
    if (existingKeys.has(scopedKey)) return setError(`"${scopedKey}" already exists.`)
    onStage(scopedKey, value)
  }
  return (
    <div className="space-y-2 rounded-lg border border-hairline bg-surface-elevated px-3 py-3">
      <Input
        autoFocus
        value={key}
        onChange={(e) => setKey(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
          if (e.key === 'Escape') onCancel()
        }}
        placeholder="KEY_NAME"
        className="h-8 font-mono"
        aria-label="New key name"
      />
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
          if (e.key === 'Escape') onCancel()
        }}
        placeholder={`Value in ${env}`}
        className="h-8 font-mono"
        aria-label={`Value in ${env}`}
      />
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={submit} disabled={!key.trim()}>
          Stage
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

export function MobileSecretsList({
  mount,
  app,
  env,
  environments,
  onEnvChange,
  items,
  isPending,
  allRowsCount,
  detailKey,
  detailRow,
  onToggleDetail,
  onOpenFolder,
  onResetFilters,
  revealAll,
  revealedCells,
  onToggleReveal,
  capabilitiesByEnv,
  secretsByEnv,
  versionsByEnv,
  metadataByEnv,
  onStageValue,
  onDeleteKey,
  onViewHistory,
  onCloseDetail,
  invalidateEnv,
  draftOpen,
  existingKeys,
  scope,
  onDraftCancel,
  onDraftStage,
}: {
  mount: string
  app: string
  env: string
  environments: string[]
  onEnvChange: (env: string) => void
  items: DisplayItem[]
  isPending: boolean
  allRowsCount: number
  detailKey: string | null
  detailRow: SecretMatrixRow | undefined
  onToggleDetail: (key: string, focusEnv?: string) => void
  onOpenFolder: (path: string) => void
  onResetFilters: () => void
  revealAll: boolean
  revealedCells: Record<string, boolean>
  onToggleReveal: (env: string, key: string) => void
  capabilitiesByEnv: Record<string, EnvCapabilities>
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  onStageValue: (env: string, key: string, value: string | null) => void
  onDeleteKey: (row: SecretMatrixRow) => void
  onViewHistory: (env: string, version?: number) => void
  onCloseDetail: () => void
  invalidateEnv: (env: string) => Promise<void> | void
  draftOpen: boolean
  existingKeys: Set<string>
  scope: string
  onDraftCancel: () => void
  onDraftStage: (scopedKey: string, value: string) => void
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <EnvSegmented value={env} onChange={onEnvChange} options={environments} />
        <span className="inline-flex shrink-0 items-center gap-0.5">
          <span className="text-xs text-fg-subtle tabular-nums">
            {isPending ? '…' : `${allRowsCount} ${allRowsCount === 1 ? 'key' : 'keys'}`}
          </span>
          {!isPending && allRowsCount > 0 ? <LegendPopover /> : null}
        </span>
      </div>

      {draftOpen ? (
        <MobileDraftRow
          env={env}
          existingKeys={existingKeys}
          scope={scope}
          onCancel={onDraftCancel}
          onStage={onDraftStage}
        />
      ) : null}

      <TableShell>
        {isPending ? (
          <div aria-busy="true" className="divide-y divide-hairline">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="space-y-2 px-3 py-3">
                <div className="h-3 w-40 animate-pulse rounded-sm bg-surface-hover" />
                <div className="h-3 w-56 animate-pulse rounded-sm bg-surface-hover" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-start gap-2 px-3 py-8">
            <p className="text-sm text-fg-muted">
              {allRowsCount === 0 ? 'No secrets yet.' : 'No keys match these filters.'}
            </p>
            {allRowsCount > 0 ? (
              <Button variant="secondary" size="sm" onClick={onResetFilters}>
                Reset filters
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {items.map((item) =>
              item.kind === 'folder' ? (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenFolder(item.fullPath)}
                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-3 text-left transition-colors hover:bg-row-hover"
                >
                  <Folder className="size-4 shrink-0 text-fg-subtle" />
                  <span className="min-w-0 flex-1 font-mono text-sm break-all text-fg">
                    {item.name}
                  </span>
                  <span className="shrink-0 text-2xs text-fg-subtle tabular-nums">
                    {item.folderCount} {item.folderCount === 1 ? 'folder' : 'folders'} ·{' '}
                    {item.keyCount} {item.keyCount === 1 ? 'key' : 'keys'}
                  </span>
                </button>
              ) : (
                <MobileKeyRow
                  key={item.id}
                  row={item.row}
                  env={env}
                  caps={capabilitiesByEnv[env]}
                  revealed={revealedCells[`${env}:${item.row.key}`] ?? revealAll}
                  onToggleReveal={() => onToggleReveal(env, item.row.key)}
                  isOpen={detailKey === item.row.key}
                  onToggle={() => onToggleDetail(item.row.key, env)}
                  detail={
                    detailKey === item.row.key && detailRow ? (
                      <RowDetailPanel
                        mount={mount}
                        app={app}
                        row={detailRow}
                        environments={environments}
                        secretsByEnv={secretsByEnv}
                        versionsByEnv={versionsByEnv}
                        metadataByEnv={metadataByEnv}
                        capabilitiesByEnv={capabilitiesByEnv}
                        onStageValue={onStageValue}
                        onDeleteKey={onDeleteKey}
                        onViewHistory={onViewHistory}
                        onClose={onCloseDetail}
                        invalidateEnv={invalidateEnv}
                      />
                    ) : null
                  }
                />
              ),
            )}
          </div>
        )}
      </TableShell>
    </div>
  )
}

export function MobileKeyRow({
  row,
  env,
  caps,
  revealed,
  onToggleReveal,
  isOpen,
  onToggle,
  detail,
}: {
  row: SecretMatrixRow
  env: string
  caps?: EnvCapabilities
  revealed: boolean
  onToggleReveal: () => void
  isOpen: boolean
  onToggle: () => void
  detail: ReactNode
}) {
  const cell = row.cells[env]
  const canRead = caps?.canRead ?? false
  // "Not set" on the value line already says what the missing dot would.
  const showMissingDot =
    row.diffStatus === 'missing' && !(canRead && !cell?.exists && !cell?.isDeleted)
  return (
    <div className="px-3 py-3">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-start gap-1.5 text-left"
        aria-expanded={isOpen}
      >
        <span className="min-w-0 flex-1 font-mono text-sm break-all text-fg">{row.key}</span>
        {row.diffStatus === 'differs' ? (
          <span
            className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-warning"
            title="Values differ across environments"
            aria-label="Values differ across environments"
          />
        ) : showMissingDot ? (
          <span
            className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-danger"
            title="Missing in some environments"
            aria-label="Missing in some environments"
          />
        ) : null}
        {row.description || row.tags.length > 0 ? (
          <span
            className="mt-0.5 inline-flex shrink-0 text-fg-subtle"
            title={[row.description, row.tags.join(' · ')].filter(Boolean).join(' — ')}
            aria-label="Has description or tags"
          >
            <StickyNote className="size-3" />
          </span>
        ) : null}
      </button>
      <div className="mt-1.5 flex items-start gap-2">
        {!canRead ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
            <Lock className="size-3.5" /> No read access
          </span>
        ) : cell?.isDeleted ? (
          <span className="font-mono text-sm text-fg-subtle line-through">
            {cell.value ? MASK : 'removed'}
          </span>
        ) : !cell?.exists ? (
          <span className="text-xs text-fg-subtle">Not set</span>
        ) : row.valueType === 'boolean' ? (
          <span className="font-mono text-sm text-fg">{cell.effectiveValue}</span>
        ) : revealed ? (
          <span className="min-w-0 flex-1 font-mono text-sm break-all text-fg">
            {cell.effectiveValue}
          </span>
        ) : (
          <span className="min-w-0 flex-1 font-mono text-sm text-fg-subtle">{MASK}</span>
        )}
        {cell?.isDirty ? (
          <span
            className="inline-block size-1.5 shrink-0 self-center rounded-full bg-warning"
            title="Staged change"
            aria-label="Staged change"
          />
        ) : null}
        {canRead && cell?.exists && !cell.isDeleted && row.valueType !== 'boolean' ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto size-5 shrink-0 self-start"
            aria-label={revealed ? `Mask ${row.key} in ${env}` : `Reveal ${row.key} in ${env}`}
            onClick={onToggleReveal}
          >
            {revealed ? <EyeOff /> : <Eye />}
          </Button>
        ) : null}
      </div>
      {detail ? <div className="-mx-3 mt-3">{detail}</div> : null}
    </div>
  )
}
