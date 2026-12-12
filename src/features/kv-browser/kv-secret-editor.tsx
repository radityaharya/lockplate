import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Copy,
  Eye,
  EyeOff,
  FolderTree,
  History,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { PropertyList } from '@/components/layout/page'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { cn, formatRelativeTime, normalizeSubPath } from '@/lib/utils'
import type { EditableKvRow, KvVersionRow } from './kv-browser-types'
import { KvSecretTable } from './kv-secret-table'

export interface KvSecretEditorProps {
  mount: string
  path: string
  secretPath: string
  meta: KvMetadata | null | undefined
  versions: KvVersionRow[]
  metadataPending: boolean
  secretPending: boolean
  secretError: unknown
  currentVersion: number
  editing: boolean
  rows: EditableKvRow[]
  dirty: boolean
  validationError: string | null
  casConflict: string | null
  globalRevealed: boolean
  revealedOverrides: Record<string, boolean>
  copiedRowId: string | null
  versionsOpen: boolean
  savePending: boolean
  onStartEditing: () => void
  onDiscardChanges: () => void
  onSave: () => void
  onReloadSecret: () => void
  onToggleVersions: () => void
  onOpenDelete: () => void
  onCopyJson: () => void
  onToggleGlobalReveal: () => void
  onToggleRowReveal: (id: string) => void
  onUpdateRow: (id: string, field: 'key' | 'value', value: string) => void
  onRemoveRow: (id: string) => void
  onAddRow: () => void
  onCopyRowValue: (row: EditableKvRow) => void
  onCreateSecret: () => void
}

export function KvSecretEditor({
  mount,
  path,
  secretPath,
  meta,
  versions,
  metadataPending,
  secretPending,
  secretError,
  currentVersion,
  editing,
  rows,
  dirty,
  validationError,
  casConflict,
  globalRevealed,
  revealedOverrides,
  copiedRowId,
  versionsOpen,
  savePending,
  onStartEditing,
  onDiscardChanges,
  onSave,
  onReloadSecret,
  onToggleVersions,
  onOpenDelete,
  onCopyJson,
  onToggleGlobalReveal,
  onToggleRowReveal,
  onUpdateRow,
  onRemoveRow,
  onAddRow,
  onCopyRowValue,
  onCreateSecret,
}: KvSecretEditorProps) {
  const secretSegments = secretPath.split('/').filter(Boolean)
  const isAppEnvPath = secretSegments.length === 2
  const cleanPath = normalizeSubPath(path)

  if (!secretPath) {
    return (
      <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-hairline-strong px-6 py-8">
        <FolderTree className="size-5 text-fg-subtle" aria-hidden />
        <p className="text-sm font-medium text-fg">Select a secret</p>
        <p className="max-w-md text-sm text-fg-muted">
          Choose a secret from{' '}
          <span className="font-mono">
            {mount}
            {cleanPath ? `/${cleanPath}` : ''}
          </span>{' '}
          to view its values.
        </p>
        <div className="mt-2">
          <Button size="sm" variant="secondary" onClick={onCreateSecret}>
            <Plus className="size-3.5" />
            New secret
          </Button>
        </div>
      </div>
    )
  }

  if (secretPending) {
    return (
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
    )
  }

  if (secretError) {
    return (
      <div>
        <p className="text-sm text-danger">
          Couldn’t read{' '}
          <span className="font-mono">
            {mount}/{secretPath}
          </span>
          . {secretError instanceof Error ? secretError.message : ''}
        </p>
        <div className="mt-4 flex gap-2">
          <Button size="sm" variant="secondary" onClick={onReloadSecret}>
            Retry
          </Button>
          {meta ? (
            <Button
              size="sm"
              variant="secondary"
              aria-expanded={versionsOpen}
              onClick={onToggleVersions}
            >
              <History className="size-3.5" />
              Versions
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-mono text-base font-medium text-fg">
            {mount}/{secretPath}
          </h2>
          {isAppEnvPath ? (
            <Link
              to="/apps/$mount/$app"
              params={{ mount, app: secretSegments[0] ?? '' }}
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
              onClick={onToggleGlobalReveal}
            >
              {globalRevealed ? <EyeOff /> : <Eye />}
              {globalRevealed ? 'Mask' : 'Reveal'}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={onCopyJson}>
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
              <DropdownMenuItem aria-expanded={versionsOpen} onClick={onToggleVersions}>
                <History className="size-4" />
                {versionsOpen ? 'Hide versions' : 'Versions'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onClick={onOpenDelete}>
                <Trash2 className="size-4" />
                Delete secret
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {editing ? (
            <>
              <Button size="sm" variant="secondary" onClick={onDiscardChanges}>
                Discard
              </Button>
              <Button
                size="sm"
                disabled={!dirty || Boolean(validationError) || savePending}
                onClick={onSave}
              >
                {savePending ? 'Saving…' : 'Save'}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="secondary" onClick={onStartEditing}>
              Edit
            </Button>
          )}
        </div>
      </div>

      <div className="mt-5">
        <PropertyList
          columns={3}
          items={[
            { label: 'Version', mono: true, value: `v${currentVersion}` },
            {
              label: 'Created',
              value: metadataPending ? (
                <Skeleton className="h-4 w-24" />
              ) : meta?.created_time ? (
                <span title={meta.created_time}>{formatRelativeTime(meta.created_time)}</span>
              ) : (
                '—'
              ),
            },
            {
              label: 'Updated',
              value: metadataPending ? (
                <Skeleton className="h-4 w-24" />
              ) : meta?.updated_time ? (
                <span title={meta.updated_time}>{formatRelativeTime(meta.updated_time)}</span>
              ) : (
                '—'
              ),
            },
            {
              label: 'Versions kept',
              mono: true,
              value: metadataPending ? (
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
              value: metadataPending ? (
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
          {validationError ? <p className="text-sm text-danger">{validationError}</p> : null}
        </div>
      ) : null}

      {casConflict ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-2">
          <p className="text-sm text-danger">{casConflict}</p>
          <Button size="sm" variant="secondary" onClick={onReloadSecret}>
            <RefreshCw className="size-3.5" />
            Reload latest
          </Button>
        </div>
      ) : null}

      <div className="mt-4">
        <KvSecretTable
          editing={editing}
          rows={rows}
          globalRevealed={globalRevealed}
          revealedOverrides={revealedOverrides}
          copiedRowId={copiedRowId}
          onToggleRowReveal={onToggleRowReveal}
          onUpdateRow={onUpdateRow}
          onRemoveRow={onRemoveRow}
          onAddRow={onAddRow}
          onCopyRowValue={onCopyRowValue}
        />
      </div>
    </>
  )
}
