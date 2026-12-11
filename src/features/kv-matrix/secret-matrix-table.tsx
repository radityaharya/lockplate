import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ColumnFiltersState,
  type ColumnVisibilityState,
  type SortingState,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Braces,
  Check,
  Columns3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileJson,
  FileText,
  FolderPlus,
  History,
  KeyRound,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Terminal,
  ToggleLeft,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { serializeSecrets, type ExportFormat } from '@/lib/env-parser'
import { OpenBaoError } from '@/lib/openbao/client'
import type { SecretValueType } from '@/lib/openbao/metadata'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { KvMetadata } from '@/lib/openbao/schemas'
import type { MatrixSearch } from '@/lib/router-search'
import { cn, envToneClass, sortEnvironmentNames } from '@/lib/utils'
import { AddEnvDialog } from './add-env-dialog'
import { AddSecretDialog } from './add-secret-dialog'
import {
  buildEnvCapabilityPaths,
  buildEnvSubPath,
  buildMatrixRows,
  countStagedChanges,
  extractAppMetadata,
  mergeStagedChanges,
  normalizeSecretData,
  parseEnvCapabilities,
  setStagedCellValue,
  type EnvCapabilities,
  type SecretCellState,
  type SecretMatrixRow,
  type StagedChanges,
} from './matrix-builder'
import { MetadataDrawer, type MetadataDrawerTarget } from './metadata-drawer'
import { StagedChangesDock } from './staged-changes-dock'

export interface KvMatrixWorkspaceProps {
  mount: string
  app: string
  search: MatrixSearch
  onSearchChange: (updater: (prev: MatrixSearch) => MatrixSearch) => void
  onOpenVersions: (opts: { env: string; path: string }) => void
  onOpenPromote: (opts: {
    environments: string[]
    secretsByEnv: Record<string, Record<string, string>>
    versionsByEnv: Record<string, number>
    capabilitiesByEnv: Record<string, EnvCapabilities>
    defaultSourceEnv?: string
    defaultTargetEnv?: string
  }) => void
  onOpenImport: (opts: {
    environments: string[]
    secretsByEnv: Record<string, Record<string, string>>
    versionsByEnv: Record<string, number>
    capabilitiesByEnv: Record<string, EnvCapabilities>
    defaultEnv?: string
  }) => void
  externalStaged?: StagedChanges
  onConsumeExternalStaged?: () => void
}

const matrixFeatures = tableFeatures({
  columnVisibilityFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
  },
})

const columnHelper = createColumnHelper<typeof matrixFeatures, SecretMatrixRow>()

interface KeyFilterCriteria {
  diff?: MatrixSearch['diff']
  tag?: string
}

interface RichEditorTarget {
  key: string
  env: string
  valueType: SecretValueType
  initialValue: string
}

function maskSecretValue(value: string): string {
  if (value.length === 0) return '(empty)'
  const dots = Math.min(Math.max(value.length, 6), 16)
  return '•'.repeat(dots)
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function ValueTypePill({ valueType }: { valueType: SecretValueType }) {
  if (valueType === 'string') return null
  if (valueType === 'boolean') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded border border-info/30 bg-info/12 px-1 py-0 text-[9px] font-semibold tracking-wide text-info uppercase">
        <ToggleLeft className="size-2.5" />
        bool
      </span>
    )
  }
  if (valueType === 'json') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded border border-accent/30 bg-accent-soft px-1 py-0 text-[9px] font-semibold tracking-wide text-accent uppercase">
        <Braces className="size-2.5" />
        json
      </span>
    )
  }
  if (valueType === 'url') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded border border-hairline-strong bg-surface-elevated px-1 py-0 text-[9px] font-semibold tracking-wide text-fg-muted uppercase">
        <Link2 className="size-2.5" />
        url
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-0.5 rounded border border-warning/30 bg-warning/12 px-1 py-0 text-[9px] font-semibold tracking-wide text-warning uppercase">
      <FileCode2 className="size-2.5" />
      multi
    </span>
  )
}

interface MatrixCellProps {
  row: SecretMatrixRow
  env: string
  cell: SecretCellState
  capabilities: EnvCapabilities
  environments: readonly string[]
  isRevealed: boolean
  isEditing: boolean
  onToggleReveal: () => void
  onStartEdit: () => void
  onCancelEdit: () => void
  onStageValue: (value: string | null) => void
  onRevertCell: () => void
  onOpenRichEditor: (initialValue: string) => void
}

interface InlineCellEditorProps {
  initialValue: string
  dirtyClass: string
  onCommit: (value: string) => void
  onCancel: () => void
}

function InlineCellEditor({ initialValue, dirtyClass, onCommit, onCancel }: InlineCellEditorProps) {
  const [draft, setDraft] = useState(initialValue)

  const handleCommit = () => {
    onCommit(draft)
  }

  return (
    <div className={cn('flex h-full items-center gap-1.5 px-2 py-1.5', dirtyClass)}>
      <Input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={handleCommit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            handleCommit()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          }
        }}
        className="h-7 flex-1 border-accent/60 bg-canvas px-2 font-mono text-xs"
        placeholder="Enter secret value…"
      />
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleCommit}
        title="Stage value (Enter)"
        className="size-6 text-accent hover:bg-accent-soft"
      >
        <Check className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onCancel}
        title="Cancel (Esc)"
        className="size-6 text-fg-subtle hover:text-fg"
      >
        <X className="size-3.5" />
      </Button>
    </div>
  )
}

function MatrixCell({
  row,
  env,
  cell,
  capabilities,
  environments,
  isRevealed,
  isEditing,
  onToggleReveal,
  onStartEdit,
  onCancelEdit,
  onStageValue,
  onRevertCell,
  onOpenRichEditor,
}: MatrixCellProps) {
  const [copied, setCopied] = useState(false)
  const [isPeeking, setIsPeeking] = useState(false)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const siblingSources = useMemo(() => {
    return environments
      .filter((other) => other !== env && row.cells[other]?.exists)
      .map((other) => ({
        env: other,
        value: row.cells[other]?.effectiveValue ?? '',
      }))
  }, [environments, env, row.cells])

  const handleCopy = async () => {
    if (cell.effectiveValue === undefined) return
    try {
      await navigator.clipboard.writeText(cell.effectiveValue)
      setCopied(true)
      toast.success(`Copied ${row.key} (${env})`)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400)
    } catch {
      toast.error('Clipboard access denied')
    }
  }

  const isAdded = cell.isDirty && cell.value === undefined && !cell.isDeleted
  const isModified = cell.isDirty && cell.value !== undefined && !cell.isDeleted
  const dirtyClass = cell.isDeleted
    ? 'ring-1 ring-inset ring-danger/55 bg-danger/10'
    : isAdded
      ? 'ring-1 ring-inset ring-accent/65 bg-accent/10'
      : isModified
        ? 'ring-1 ring-inset ring-warning/65 bg-warning/10'
        : ''

  if (!capabilities.canRead) {
    return (
      <div className="flex h-full items-center gap-1.5 px-3 py-2 text-[11px] text-fg-subtle">
        <Lock className="size-3 shrink-0 opacity-75" />
        <span className="truncate">No read access</span>
      </div>
    )
  }

  if (cell.isDeleted) {
    return (
      <div className={cn('flex h-full items-center justify-between gap-2 px-3 py-2', dirtyClass)}>
        <div className="flex min-w-0 items-center gap-1.5">
          <Badge variant="danger" className="px-1.5 py-0 text-[10px]">
            Deleted
          </Badge>
          <span className="truncate font-mono text-[11px] text-fg-subtle line-through">
            {cell.value ? maskSecretValue(cell.value) : 'removed'}
          </span>
        </div>
        <Button
          variant="ghost"
          size="xs"
          onClick={onRevertCell}
          className="h-6 px-1.5 text-[11px] text-fg-muted hover:text-fg"
        >
          <Undo2 className="size-3" />
          Undo
        </Button>
      </div>
    )
  }

  if (!cell.exists && !isEditing) {
    return (
      <div className="group/cell flex h-full items-center justify-between gap-2 px-3 py-2">
        <span className="font-mono text-[11px] text-fg-subtle/70 italic">unset</span>
        {capabilities.canWrite ? (
          <div className="flex items-center gap-1 opacity-70 transition-opacity group-hover/cell:opacity-100">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                if (row.valueType === 'json' || row.valueType === 'multiline') {
                  onOpenRichEditor('')
                } else if (row.valueType === 'boolean') {
                  onStageValue('false')
                } else {
                  onStartEdit()
                }
              }}
              className="h-6 border border-dashed border-hairline-strong px-2 text-[11px] text-fg-muted hover:border-accent/60 hover:bg-accent-soft hover:text-accent"
            >
              <Plus className="size-3" />
              Set
            </Button>

            {siblingSources.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-hairline bg-surface-elevated/80 px-1.5 text-[11px] font-medium text-fg-muted transition-colors hover:border-hairline-strong hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                  title="Copy value from sibling environment"
                >
                  <Copy className="size-2.5" />
                  Copy
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Copy from environment</DropdownMenuLabel>
                    {siblingSources.map((src) => {
                      const tone = envToneClass(src.env)
                      return (
                        <DropdownMenuItem
                          key={src.env}
                          onClick={() => {
                            onStageValue(src.value)
                            toast.success(`Staged ${row.key} in ${env} from ${src.env}`)
                          }}
                        >
                          <span className={cn('size-1.5 rounded-full', tone.dot)} />
                          <span className="flex-1 truncate">{src.env}</span>
                          <span className="font-mono text-[10px] text-fg-subtle">
                            {src.value.length}ch
                          </span>
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        ) : (
          <Lock className="size-3 text-fg-subtle/50" />
        )}
      </div>
    )
  }

  if (row.valueType === 'boolean' && !isEditing) {
    const isTrue = cell.effectiveValue?.trim().toLowerCase() === 'true'
    return (
      <div
        className={cn(
          'group/cell flex h-full items-center justify-between gap-2 px-3 py-2 transition-colors',
          dirtyClass,
        )}
      >
        <div className="flex items-center gap-2.5">
          <Switch
            size="sm"
            checked={isTrue}
            disabled={!capabilities.canWrite}
            onCheckedChange={(checked) => {
              if (!capabilities.canWrite) return
              onStageValue(checked ? 'true' : 'false')
            }}
            aria-label={`Toggle ${row.key} in ${env}`}
          />
          <span
            className={cn(
              'font-mono text-xs font-medium',
              isTrue ? 'text-accent' : 'text-fg-muted',
            )}
          >
            {isTrue ? 'true' : 'false'}
          </span>
        </div>

        <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/cell:opacity-100 focus-within:opacity-100">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void handleCopy()}
            title="Copy value"
            className="size-6 text-fg-subtle hover:text-fg"
          >
            {copied ? <Check className="size-3 text-accent" /> : <Copy className="size-3" />}
          </Button>
          {cell.isDirty ? (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onRevertCell}
              title="Revert staged edit"
              className="size-6 text-warning hover:text-fg"
            >
              <Undo2 className="size-3" />
            </Button>
          ) : null}
          {capabilities.canWrite ? (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onStageValue(null)}
              title={`Delete ${row.key} in ${env}`}
              className="size-6 text-fg-subtle hover:text-danger"
            >
              <Trash2 className="size-3" />
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  if (isEditing) {
    return (
      <InlineCellEditor
        initialValue={cell.effectiveValue ?? ''}
        dirtyClass={dirtyClass}
        onCommit={(value) => {
          onStageValue(value)
          onCancelEdit()
        }}
        onCancel={onCancelEdit}
      />
    )
  }

  const effective = cell.effectiveValue ?? ''
  const showPlaintext = isRevealed || isPeeking
  const isRich = row.valueType === 'json' || row.valueType === 'multiline'
  const singleLinePreview = effective.replace(/\s+/g, ' ')

  const openEditor = () => {
    if (!capabilities.canWrite) return
    if (isRich) {
      onOpenRichEditor(effective)
    } else {
      onStartEdit()
    }
  }

  return (
    <div
      className={cn(
        'group/cell relative flex h-full items-center justify-between gap-1.5 px-3 py-2 transition-colors',
        dirtyClass,
      )}
    >
      <button
        type="button"
        onClick={openEditor}
        disabled={!capabilities.canWrite}
        title={
          capabilities.canWrite
            ? isRich
              ? 'Click to open multiline / JSON editor'
              : 'Click to edit inline'
            : 'Read-only environment'
        }
        className={cn(
          'min-w-0 flex-1 truncate text-left font-mono text-xs transition-colors',
          capabilities.canWrite ? 'cursor-text hover:text-fg' : 'cursor-default',
          showPlaintext ? 'text-fg' : 'tracking-wider text-fg-muted',
          effective === '' && 'text-fg-subtle italic',
        )}
      >
        {effective === ''
          ? '(empty)'
          : showPlaintext
            ? singleLinePreview
            : maskSecretValue(effective)}
      </button>

      <div className="flex shrink-0 items-center gap-0.5 rounded-md bg-surface/90 pl-1 opacity-0 transition-opacity group-hover/cell:opacity-100 focus-within:opacity-100">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggleReveal}
          onMouseEnter={() => {
            if (!isRevealed) setIsPeeking(true)
          }}
          onMouseLeave={() => setIsPeeking(false)}
          title={isRevealed ? 'Mask value' : 'Hover to peek, click to toggle reveal'}
          className="size-6 text-fg-subtle hover:text-fg"
        >
          {isRevealed ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
        </Button>

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => void handleCopy()}
          title="Copy secret value"
          className="size-6 text-fg-subtle hover:text-fg"
        >
          {copied ? <Check className="size-3 text-accent" /> : <Copy className="size-3" />}
        </Button>

        {capabilities.canWrite ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={openEditor}
            title={isRich ? 'Open JSON / multiline editor' : 'Edit value'}
            className="size-6 text-fg-subtle hover:text-fg"
          >
            <Pencil className="size-3" />
          </Button>
        ) : null}

        {cell.isDirty ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onRevertCell}
            title="Revert staged change"
            className="size-6 text-warning hover:text-fg"
          >
            <Undo2 className="size-3" />
          </Button>
        ) : null}

        {capabilities.canWrite ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onStageValue(null)}
            title={`Remove ${row.key} from ${env}`}
            className="size-6 text-fg-subtle hover:text-danger"
          >
            <Trash2 className="size-3" />
          </Button>
        ) : null}
      </div>
    </div>
  )
}

interface RichValueDialogProps {
  target: RichEditorTarget | null
  onClose: () => void
  onSave: (env: string, key: string, value: string) => void
}

function RichValueDialog({ target, onClose, onSave }: RichValueDialogProps) {
  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-w-2xl">
        {target ? (
          <RichValueDialogBody
            key={`${target.env}:${target.key}`}
            target={target}
            onClose={onClose}
            onSave={onSave}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function RichValueDialogBody({
  target,
  onClose,
  onSave,
}: {
  target: RichEditorTarget
  onClose: () => void
  onSave: (env: string, key: string, value: string) => void
}) {
  const [draft, setDraft] = useState(target.initialValue)

  const jsonValidation = useMemo(() => {
    if (target.valueType !== 'json') return null
    const trimmed = draft.trim()
    if (!trimmed) return { valid: true as const, error: null }
    try {
      JSON.parse(trimmed)
      return { valid: true as const, error: null }
    } catch (err) {
      return {
        valid: false as const,
        error: err instanceof Error ? err.message : 'Invalid JSON',
      }
    }
  }, [target.valueType, draft])

  const lineCount = draft ? draft.split('\n').length : 1

  const handleFormatJson = () => {
    try {
      const parsed: unknown = JSON.parse(draft)
      setDraft(JSON.stringify(parsed, null, 2))
    } catch {
      toast.error('Cannot format invalid JSON')
    }
  }

  const handleCommit = () => {
    if (jsonValidation && !jsonValidation.valid) {
      toast.error('Fix JSON syntax errors before staging')
      return
    }
    onSave(target.env, target.key, draft)
    onClose()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 font-mono text-sm">
          {target.valueType === 'json' ? (
            <Braces className="size-4 text-accent" />
          ) : (
            <FileCode2 className="size-4 text-warning" />
          )}
          <span className="truncate">{target.key}</span>
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-sans text-[11px] font-medium',
              envToneClass(target.env).badge,
            )}
          >
            <span className={cn('size-1.5 rounded-full', envToneClass(target.env).dot)} />
            {target.env}
          </span>
        </DialogTitle>
        <DialogDescription>
          Edit {target.valueType === 'json' ? 'JSON document' : 'multiline secret'} value. Press{' '}
          <Kbd>⌘↵</Kbd> to stage.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-[11px] text-fg-subtle">
          <div className="flex items-center gap-2">
            <span className="tabular-nums">
              {lineCount} {lineCount === 1 ? 'line' : 'lines'} · {draft.length} chars
            </span>
            {jsonValidation ? (
              jsonValidation.valid ? (
                <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                  Valid JSON
                </Badge>
              ) : (
                <Badge variant="danger" className="px-1.5 py-0 text-[10px]">
                  Invalid JSON
                </Badge>
              )
            ) : null}
          </div>
          {target.valueType === 'json' ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={handleFormatJson}
              disabled={!jsonValidation?.valid || !draft.trim()}
            >
              <Sparkles className="size-3" />
              Format JSON
            </Button>
          ) : null}
        </div>

        <Textarea
          autoFocus
          rows={12}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              handleCommit()
            }
          }}
          className="min-h-[260px] resize-y font-mono text-xs leading-relaxed"
          placeholder={
            target.valueType === 'json'
              ? '{\n  "key": "value"\n}'
              : 'Paste multiline secret or certificate…'
          }
        />

        {jsonValidation && !jsonValidation.valid && jsonValidation.error ? (
          <p className="font-mono text-[11px] text-danger">{jsonValidation.error}</p>
        ) : null}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="default"
          onClick={handleCommit}
          disabled={Boolean(jsonValidation && !jsonValidation.valid)}
        >
          <Check className="size-3.5" />
          Stage Value
        </Button>
      </DialogFooter>
    </>
  )
}

export function KvMatrixWorkspace({
  mount,
  app,
  search,
  onSearchChange,
  onOpenVersions,
  onOpenPromote,
  onOpenImport,
  externalStaged,
  onConsumeExternalStaged,
}: KvMatrixWorkspaceProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  const [staged, setStaged] = useState<StagedChanges>({})
  const [revealAll, setRevealAll] = useState(false)
  const [revealedCells, setRevealedCells] = useState<Record<string, boolean>>({})
  const [editingCell, setEditingCell] = useState<{ key: string; env: string } | null>(null)
  const [richEditorTarget, setRichEditorTarget] = useState<RichEditorTarget | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [addSecretOpen, setAddSecretOpen] = useState(false)
  const [addEnvOpen, setAddEnvOpen] = useState(false)
  const [metadataTarget, setMetadataTarget] = useState<MetadataDrawerTarget | null>(null)
  const [metadataDefaultEnv, setMetadataDefaultEnv] = useState<string | undefined>(undefined)

  const [sorting, setSorting] = useState<SortingState>([{ id: 'key', desc: false }])
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({})

  // Local search input debounced with TanStack Pacer and synced with URL search.q
  const [searchDraft, setSearchDraft] = useState(search.q ?? '')
  const [debouncedQuery] = useDebouncedValue(searchDraft, { wait: 160 })

  useEffect(() => {
    const incoming = search.q ?? ''
    setSearchDraft((prev) => (prev === incoming ? prev : incoming))
  }, [search.q])

  useEffect(() => {
    const normalized = debouncedQuery.trim() || undefined
    if (normalized !== search.q) {
      onSearchChange((prev) => {
        if (prev.q === normalized) return prev
        return { ...prev, q: normalized }
      })
    }
  }, [debouncedQuery, search.q, onSearchChange])

  // Clear local UI state when switching mount/app
  useEffect(() => {
    setStaged({})
    setRevealAll(false)
    setRevealedCells({})
    setEditingCell(null)
    setRichEditorTarget(null)
    setReviewOpen(false)
    setColumnVisibility({})
  }, [mount, app])

  // Sync URL drawer=metadata parameter
  useEffect(() => {
    if (search.drawer === 'metadata') {
      if (search.key) {
        setMetadataTarget({ mode: 'key', key: search.key, inferredType: 'string' })
      } else {
        setMetadataTarget({ mode: 'app' })
      }
      if (search.env) {
        setMetadataDefaultEnv(search.env)
      }
    }
  }, [search.drawer, search.key, search.env])

  // 1. Discover sibling environments under `${mount}/${app}`
  const envListQuery = useQuery(baoQueries.kvList(client, mount, app))

  const environments = useMemo(() => {
    const raw = envListQuery.data ?? []
    const cleaned = raw.map((item) => item.replace(/\/+$/, '')).filter(Boolean)
    return sortEnvironmentNames([...new Set(cleaned)])
  }, [envListQuery.data])

  // 2. Fetch all environments' secrets & metadata in parallel
  const secretQueries = useQueries({
    queries: environments.map((env) => ({
      ...baoQueries.kvSecret(client, mount, buildEnvSubPath(app, env)),
      retry: (failureCount: number, error: Error) => {
        if (error instanceof OpenBaoError && (error.isNotFound || error.isPermissionDenied)) {
          return false
        }
        return failureCount < 1
      },
    })),
  })

  const metadataQueries = useQueries({
    queries: environments.map((env) => ({
      ...baoQueries.kvMetadata(client, mount, buildEnvSubPath(app, env)),
    })),
  })

  // 3. Batch one /v1/sys/capabilities-self request for all env data & metadata paths
  const capabilityPaths = useMemo(() => {
    const paths: string[] = []
    for (const env of environments) {
      const { dataPath, metadataPath } = buildEnvCapabilityPaths(mount, app, env)
      paths.push(dataPath, metadataPath)
    }
    return paths
  }, [environments, mount, app])

  const capabilitiesQuery = useQuery(baoQueries.capabilities(client, capabilityPaths))

  // Build lookup maps per env
  const { secretsByEnv, versionsByEnv, metadataByEnv, capabilitiesByEnv, isFetchingAny } =
    useMemo(() => {
      const nextSecrets: Record<string, Record<string, string>> = {}
      const nextVersions: Record<string, number> = {}
      const nextMeta: Record<string, KvMetadata | null | undefined> = {}
      const nextCaps: Record<string, EnvCapabilities> = {}
      let fetching = envListQuery.isFetching || capabilitiesQuery.isFetching

      for (let idx = 0; idx < environments.length; idx++) {
        const env = environments[idx]
        if (!env) continue
        const sQuery = secretQueries[idx]
        const mQuery = metadataQueries[idx]

        if (sQuery?.isFetching || mQuery?.isFetching) fetching = true

        nextSecrets[env] = normalizeSecretData(sQuery?.data?.data)
        nextVersions[env] = sQuery?.data?.metadata.version ?? mQuery?.data?.current_version ?? 0
        nextMeta[env] = mQuery?.data

        nextCaps[env] = parseEnvCapabilities(capabilitiesQuery.data, mount, app, env)
      }

      return {
        secretsByEnv: nextSecrets,
        versionsByEnv: nextVersions,
        metadataByEnv: nextMeta,
        capabilitiesByEnv: nextCaps,
        isFetchingAny: fetching,
      }
    }, [
      environments,
      secretQueries,
      metadataQueries,
      capabilitiesQuery.data,
      capabilitiesQuery.isFetching,
      envListQuery.isFetching,
      mount,
      app,
    ])

  // Consume externalStaged changes (e.g. from Promote or Import wizards)
  useEffect(() => {
    if (!externalStaged) return
    const incomingSummary = countStagedChanges(externalStaged)
    if (incomingSummary.totalEdits > 0) {
      setStaged((prev) => mergeStagedChanges(prev, externalStaged, secretsByEnv))
      toast.success(
        `Staged ${incomingSummary.totalEdits} ${incomingSummary.totalEdits === 1 ? 'change' : 'changes'} into the matrix`,
      )
    }
    onConsumeExternalStaged?.()
  }, [externalStaged, secretsByEnv, onConsumeExternalStaged])

  // Build matrix rows & derived stats
  const allRows = useMemo(
    () =>
      buildMatrixRows({
        environments,
        secretsByEnv,
        versionsByEnv,
        metadataByEnv,
        staged,
      }),
    [environments, secretsByEnv, versionsByEnv, metadataByEnv, staged],
  )

  const appMetadata = useMemo(
    () => extractAppMetadata(environments, metadataByEnv),
    [environments, metadataByEnv],
  )

  const existingKeysSet = useMemo(() => new Set(allRows.map((r) => r.key)), [allRows])

  const { differsCount, missingCount, allTags } = useMemo(() => {
    let differs = 0
    let missing = 0
    const tagSet = new Set<string>()
    for (const row of allRows) {
      if (row.diffStatus === 'differs') differs += 1
      if (row.diffStatus === 'missing') missing += 1
      for (const tag of row.tags) tagSet.add(tag)
    }
    return {
      differsCount: differs,
      missingCount: missing,
      allTags: [...tagSet].sort((a, b) => a.localeCompare(b)),
    }
  }, [allRows])

  const stagedSummary = useMemo(() => countStagedChanges(staged), [staged])

  // Stage mutations
  const handleStageCell = useCallback(
    (env: string, key: string, value: string | null) => {
      setStaged((prev) => setStagedCellValue(prev, env, key, value, secretsByEnv[env]?.[key]))
    },
    [secretsByEnv],
  )

  const handleRevertCell = useCallback((env: string, key: string) => {
    setStaged((prev) => {
      const envMap = prev[env]
      if (!envMap || !(key in envMap)) return prev
      const nextEnvMap = { ...envMap }
      delete nextEnvMap[key]
      const next: StagedChanges = { ...prev }
      if (Object.keys(nextEnvMap).length === 0) {
        delete next[env]
      } else {
        next[env] = nextEnvMap
      }
      return next
    })
  }, [])

  const handleDeleteKeyAcrossEnvs = useCallback(
    (row: SecretMatrixRow) => {
      const targetEnvs = environments.filter(
        (env) => capabilitiesByEnv[env]?.canWrite && row.cells[env]?.exists,
      )
      if (targetEnvs.length === 0) {
        toast.info(`No writable environments contain ${row.key}`)
        return
      }
      setStaged((prev) => {
        let next = prev
        for (const env of targetEnvs) {
          next = setStagedCellValue(next, env, row.key, null, secretsByEnv[env]?.[row.key])
        }
        return next
      })
      toast.info(
        `Staged deletion of ${row.key} across ${targetEnvs.length} ${targetEnvs.length === 1 ? 'environment' : 'environments'}`,
      )
    },
    [environments, capabilitiesByEnv, secretsByEnv],
  )

  const handleDiscardEnv = useCallback((env: string) => {
    setStaged((prev) => {
      if (!(env in prev)) return prev
      const next = { ...prev }
      delete next[env]
      return next
    })
  }, [])

  const handleEnvCommitted = useCallback(
    async (env: string) => {
      handleDiscardEnv(env)
      const subPath = buildEnvSubPath(app, env)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvSecret(mount, subPath) }),
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) }),
      ])
    },
    [handleDiscardEnv, queryClient, mount, app],
  )

  const handleReloadLatest = useCallback(
    async (env: string) => {
      const subPath = buildEnvSubPath(app, env)
      try {
        const fresh = await queryClient.fetchQuery({
          ...baoQueries.kvSecret(client, mount, subPath),
          staleTime: 0,
        })
        await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) })
        return {
          secrets: normalizeSecretData(fresh.data),
          version: fresh.metadata.version,
        }
      } catch {
        return null
      }
    },
    [client, queryClient, mount, app],
  )

  const handleRefreshAll = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
    await Promise.all(
      environments.flatMap((env) => {
        const subPath = buildEnvSubPath(app, env)
        return [
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvSecret(mount, subPath) }),
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) }),
        ]
      }),
    )
    toast.success('Refreshed environments from OpenBao')
  }, [queryClient, mount, app, environments])

  const handleExportEnv = useCallback(
    async (env: string, format: ExportFormat, mode: 'copy' | 'download') => {
      const effectiveSecrets: Record<string, string> = {}
      for (const row of allRows) {
        const cell = row.cells[env]
        if (cell?.exists && cell.effectiveValue !== undefined) {
          effectiveSecrets[row.key] = cell.effectiveValue
        }
      }
      const serialized = serializeSecrets(effectiveSecrets, format)
      if (mode === 'copy') {
        try {
          await navigator.clipboard.writeText(serialized)
          toast.success(`Copied ${env} secrets as ${format.toUpperCase()}`)
        } catch {
          toast.error('Clipboard access denied')
        }
      } else {
        const ext = format === 'json' ? 'json' : format === 'shell' ? 'sh' : 'env'
        const mime =
          format === 'json'
            ? 'application/json'
            : format === 'shell'
              ? 'text/x-shellscript'
              : 'text/plain'
        downloadTextFile(`${app}-${env}.${ext}`, serialized, mime)
        toast.success(`Downloaded ${app}-${env}.${ext}`)
      }
    },
    [allRows, app],
  )

  const toggleRevealAll = useCallback(() => {
    setRevealAll((prev) => {
      const next = !prev
      toast.info(next ? 'Revealed all secret values' : 'Masked all secret values')
      return next
    })
    setRevealedCells({})
  }, [])

  // Hotkeys via TanStack Hotkeys
  useHotkey('/', () => {
    searchInputRef.current?.focus()
    searchInputRef.current?.select()
  })

  useHotkey('Mod+Shift+R', () => {
    toggleRevealAll()
  })

  useHotkey('Mod+N', () => {
    setAddSecretOpen(true)
  })

  useHotkey('Mod+I', () => {
    onOpenImport({
      environments: [...environments],
      secretsByEnv,
      versionsByEnv,
      capabilitiesByEnv,
      defaultEnv: environments.find((env) => capabilitiesByEnv[env]?.canWrite) ?? environments[0],
    })
  })

  useHotkey('Mod+S', (event) => {
    event.preventDefault()
    if (stagedSummary.totalEdits > 0) {
      setReviewOpen(true)
    } else {
      toast.info('No staged changes to commit')
    }
  })

  // Table filter & column definitions (TanStack Table v9.3.1)
  const columnFilters = useMemo<ColumnFiltersState>(() => {
    const activeDiff = search.diff && search.diff !== 'all' ? search.diff : undefined
    const activeTag = search.tag || undefined
    if (!activeDiff && !activeTag) return []
    const criteria: KeyFilterCriteria = { diff: activeDiff, tag: activeTag }
    return [{ id: 'key', value: criteria }]
  }, [search.diff, search.tag])

  const columns = useMemo<ColumnDef<typeof matrixFeatures, SecretMatrixRow, unknown>[]>(() => {
    const keyColumn = columnHelper.accessor('key', {
      id: 'key',
      enableHiding: false,
      enableSorting: true,
      sortFn: 'alphanumeric',
      filterFn: (row, _columnId, filterValue: unknown) => {
        const criteria = filterValue as KeyFilterCriteria | undefined
        if (!criteria) return true
        if (criteria.diff && criteria.diff !== 'all' && row.original.diffStatus !== criteria.diff) {
          return false
        }
        if (criteria.tag && !row.original.tags.includes(criteria.tag)) {
          return false
        }
        return true
      },
      header: ({ column }) => {
        const sorted = column.getIsSorted()
        return (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <button
              type="button"
              onClick={column.getToggleSortingHandler()}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold tracking-wide text-fg uppercase transition-colors hover:text-accent"
            >
              <KeyRound className="size-3.5 text-fg-subtle" />
              <span>Secret Key</span>
              {sorted === 'asc' ? (
                <ArrowUp className="size-3 text-accent" />
              ) : sorted === 'desc' ? (
                <ArrowDown className="size-3 text-accent" />
              ) : (
                <ArrowUpDown className="size-3 text-fg-subtle opacity-60" />
              )}
            </button>
            <span className="font-mono text-[11px] text-fg-subtle tabular-nums">
              {allRows.length} {allRows.length === 1 ? 'key' : 'keys'}
            </span>
          </div>
        )
      },
      cell: ({ row }) => {
        const item = row.original
        const hasAnyWritablePresence = environments.some(
          (env) => capabilitiesByEnv[env]?.canWrite && item.cells[env]?.exists,
        )
        return (
          <div className="group/key flex h-full items-center justify-between gap-2 px-3.5 py-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    item.diffStatus === 'missing'
                      ? 'bg-danger'
                      : item.diffStatus === 'differs'
                        ? 'bg-warning'
                        : 'bg-success/80',
                  )}
                  title={
                    item.diffStatus === 'missing'
                      ? 'Missing in one or more environments'
                      : item.diffStatus === 'differs'
                        ? 'Values differ across environments'
                        : 'Synced across all environments'
                  }
                />
                <span className="truncate font-mono text-xs font-semibold text-fg" title={item.key}>
                  {item.key}
                </span>
                <ValueTypePill valueType={item.valueType} />
                {item.diffStatus === 'differs' ? (
                  <Badge variant="warning" className="px-1.5 py-0 text-[9px]">
                    Differs
                  </Badge>
                ) : item.diffStatus === 'missing' ? (
                  <Badge variant="danger" className="px-1.5 py-0 text-[9px]">
                    Missing
                  </Badge>
                ) : null}
              </div>

              {item.description || item.tags.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {item.description ? (
                    <span
                      className="max-w-[175px] truncate text-[11px] text-fg-subtle"
                      title={item.description}
                    >
                      {item.description}
                    </span>
                  ) : null}
                  {item.tags.slice(0, 3).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        onSearchChange((prev) => ({
                          ...prev,
                          tag: prev.tag === tag ? undefined : tag,
                        }))
                      }
                      className={cn(
                        'cursor-pointer rounded border px-1 py-0 text-[9px] font-medium transition-colors',
                        search.tag === tag
                          ? 'border-accent/50 bg-accent-soft text-accent'
                          : 'border-hairline bg-surface-elevated/80 text-fg-muted hover:border-hairline-strong hover:text-fg',
                      )}
                    >
                      #{tag}
                    </button>
                  ))}
                  {item.tags.length > 3 ? (
                    <span className="text-[9px] text-fg-subtle">+{item.tags.length - 3}</span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/key:opacity-100 focus-within:opacity-100">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(item.key).then(
                          () => toast.success(`Copied key "${item.key}"`),
                          () => toast.error('Clipboard access denied'),
                        )
                      }}
                      className="size-6 text-fg-subtle hover:text-fg"
                    />
                  }
                >
                  <Copy className="size-3" />
                </TooltipTrigger>
                <TooltipContent>Copy key name</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => {
                        setMetadataDefaultEnv(undefined)
                        setMetadataTarget({
                          mode: 'key',
                          key: item.key,
                          inferredType: item.valueType,
                        })
                      }}
                      className="size-6 text-fg-subtle hover:text-accent"
                    />
                  }
                >
                  <Tag className="size-3" />
                </TooltipTrigger>
                <TooltipContent>Edit description, tags &amp; type</TooltipContent>
              </Tooltip>

              {hasAnyWritablePresence ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleDeleteKeyAcrossEnvs(item)}
                        className="size-6 text-fg-subtle hover:text-danger"
                      />
                    }
                  >
                    <Trash2 className="size-3" />
                  </TooltipTrigger>
                  <TooltipContent>Stage delete across writable envs</TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          </div>
        )
      },
    })

    const envColumns = environments.map((env) =>
      columnHelper.display({
        id: `env:${env}`,
        enableHiding: true,
        header: () => {
          const tone = envToneClass(env)
          const version = versionsByEnv[env] ?? 0
          const caps = capabilitiesByEnv[env] ?? {
            canRead: false,
            canWrite: false,
            canWriteMeta: false,
            canDelete: false,
          }
          const envStagedCount = Object.keys(staged[env] ?? {}).length
          const subPath = buildEnvSubPath(app, env)

          return (
            <div className="relative flex h-full items-center justify-between gap-2 px-3 py-2.5">
              <div className={cn('absolute inset-x-0 top-0 h-[2px]', tone.dot)} />
              <div className="flex min-w-0 items-center gap-1.5">
                <span className={cn('size-2 shrink-0 rounded-full', tone.dot)} />
                <span className="truncate text-xs font-semibold text-fg">{env}</span>
                <span className="rounded border border-hairline bg-canvas/70 px-1.5 py-0 font-mono text-[10px] font-medium text-fg-muted tabular-nums">
                  v{version}
                </span>
                {!caps.canRead ? (
                  <Badge variant="danger" className="gap-0.5 px-1.5 py-0 text-[9px]">
                    <Lock className="size-2.5" />
                    Denied
                  </Badge>
                ) : !caps.canWrite ? (
                  <Badge variant="secondary" className="gap-0.5 px-1.5 py-0 text-[9px]">
                    <Lock className="size-2.5" />
                    RO
                  </Badge>
                ) : null}
                {envStagedCount > 0 ? (
                  <Badge variant="default" className="px-1.5 py-0 text-[9px] tabular-nums">
                    {envStagedCount} staged
                  </Badge>
                ) : null}
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`${env} actions`}
                  className="inline-flex size-6.5 cursor-pointer items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                >
                  <MoreHorizontal className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-52">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>{env} actions</DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => onOpenVersions({ env, path: subPath })}>
                      <History className="size-3.5 text-fg-muted" />
                      Version History (v{version})
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        onOpenPromote({
                          environments: [...environments],
                          secretsByEnv,
                          versionsByEnv,
                          capabilitiesByEnv,
                          defaultSourceEnv: env,
                        })
                      }
                      disabled={environments.length < 2}
                    >
                      <ArrowUpRight className="size-3.5 text-fg-muted" />
                      Promote from {env}…
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        onOpenImport({
                          environments: [...environments],
                          secretsByEnv,
                          versionsByEnv,
                          capabilitiesByEnv,
                          defaultEnv: env,
                        })
                      }
                      disabled={!caps.canWrite}
                    >
                      <Upload className="size-3.5 text-fg-muted" />
                      Import into {env}…
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setMetadataDefaultEnv(env)
                        setMetadataTarget({ mode: 'app' })
                      }}
                    >
                      <Tag className="size-3.5 text-fg-muted" />
                      Environment Metadata…
                    </DropdownMenuItem>
                  </DropdownMenuGroup>

                  <DropdownMenuSeparator />

                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Copy Secrets</DropdownMenuLabel>
                    <DropdownMenuItem
                      disabled={!caps.canRead}
                      onClick={() => void handleExportEnv(env, 'dotenv', 'copy')}
                    >
                      <FileText className="size-3.5 text-fg-muted" />
                      Copy as .env
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!caps.canRead}
                      onClick={() => void handleExportEnv(env, 'json', 'copy')}
                    >
                      <FileJson className="size-3.5 text-fg-muted" />
                      Copy as JSON
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!caps.canRead}
                      onClick={() => void handleExportEnv(env, 'shell', 'copy')}
                    >
                      <Terminal className="size-3.5 text-fg-muted" />
                      Copy as Shell exports
                    </DropdownMenuItem>
                  </DropdownMenuGroup>

                  <DropdownMenuSeparator />

                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Download</DropdownMenuLabel>
                    <DropdownMenuItem
                      disabled={!caps.canRead}
                      onClick={() => void handleExportEnv(env, 'dotenv', 'download')}
                    >
                      <Download className="size-3.5 text-fg-muted" />
                      Download .env
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!caps.canRead}
                      onClick={() => void handleExportEnv(env, 'json', 'download')}
                    >
                      <Download className="size-3.5 text-fg-muted" />
                      Download .json
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!caps.canRead}
                      onClick={() => void handleExportEnv(env, 'shell', 'download')}
                    >
                      <Download className="size-3.5 text-fg-muted" />
                      Download .sh
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        },
        cell: ({ row }) => {
          const item = row.original
          const cellState = item.cells[env]
          if (!cellState) return null
          const caps = capabilitiesByEnv[env] ?? {
            canRead: false,
            canWrite: false,
            canWriteMeta: false,
            canDelete: false,
          }
          const cellKey = `${env}:${item.key}`
          const isRevealed = revealedCells[cellKey] ?? revealAll
          const isEditing = editingCell?.env === env && editingCell.key === item.key

          return (
            <MatrixCell
              row={item}
              env={env}
              cell={cellState}
              capabilities={caps}
              environments={environments}
              isRevealed={isRevealed}
              isEditing={isEditing}
              onToggleReveal={() =>
                setRevealedCells((prev) => ({
                  ...prev,
                  [cellKey]: !(prev[cellKey] ?? revealAll),
                }))
              }
              onStartEdit={() => setEditingCell({ env, key: item.key })}
              onCancelEdit={() => setEditingCell(null)}
              onStageValue={(val) => handleStageCell(env, item.key, val)}
              onRevertCell={() => handleRevertCell(env, item.key)}
              onOpenRichEditor={(initialValue) =>
                setRichEditorTarget({
                  env,
                  key: item.key,
                  valueType: item.valueType,
                  initialValue,
                })
              }
            />
          )
        },
      }),
    )

    return [keyColumn, ...envColumns] as ColumnDef<
      typeof matrixFeatures,
      SecretMatrixRow,
      unknown
    >[]
  }, [
    allRows.length,
    environments,
    versionsByEnv,
    capabilitiesByEnv,
    staged,
    app,
    search.tag,
    revealAll,
    revealedCells,
    editingCell,
    secretsByEnv,
    onSearchChange,
    onOpenVersions,
    onOpenPromote,
    onOpenImport,
    handleDeleteKeyAcrossEnvs,
    handleExportEnv,
    handleStageCell,
    handleRevertCell,
  ])

  const table = useTable({
    features: matrixFeatures,
    data: allRows,
    columns,
    state: {
      globalFilter: debouncedQuery,
      columnFilters,
      sorting,
      columnVisibility,
    },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: (row, _columnId, filterValue: unknown) => {
      const q = typeof filterValue === 'string' ? filterValue.trim().toLowerCase() : ''
      if (!q) return true
      const orig = row.original
      if (orig.key.toLowerCase().includes(q)) return true
      if (orig.description.toLowerCase().includes(q)) return true
      if (orig.tags.some((t) => t.toLowerCase().includes(q))) return true
      return false
    },
    getRowId: (row) => row.key,
  })

  const rows = table.getRowModel().rows
  const visibleLeafColumns = table.getVisibleLeafColumns()
  const visibleEnvColumnsCount = Math.max(0, visibleLeafColumns.length - 1)

  const gridTemplateColumns = useMemo(() => {
    if (visibleEnvColumnsCount === 0) return 'minmax(300px, 1fr)'
    return `300px repeat(${visibleEnvColumnsCount}, minmax(260px, 1fr))`
  }, [visibleEnvColumnsCount])

  const minTableWidth = 300 + visibleEnvColumnsCount * 260

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 64,
    overscan: 10,
  })

  const virtualRows = rowVirtualizer.getVirtualItems()
  const activeDiffFilter = search.diff ?? 'all'
  const hasActiveFilters = Boolean(searchDraft.trim() || activeDiffFilter !== 'all' || search.tag)

  const isInitialLoading = envListQuery.isLoading

  const handleCloseMetadataDrawer = (open: boolean) => {
    if (!open) {
      setMetadataTarget(null)
      if (search.drawer === 'metadata') {
        onSearchChange((prev) => ({ ...prev, drawer: undefined, key: undefined }))
      }
    }
  }

  return (
    <TooltipProvider delay={250}>
      <div className="flex h-full min-h-0 flex-col gap-4 pb-20">
        {/* Top Workspace Header */}
        <div className="flex flex-col gap-3 rounded-2xl border border-hairline bg-surface/85 p-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-hairline bg-canvas/80 px-2 py-0.5 font-mono text-[11px] font-medium text-fg-muted">
                  {mount}
                </span>
                <span className="text-fg-subtle">/</span>
                <h1 className="truncate font-mono text-lg font-semibold tracking-tight text-fg">
                  {app}
                </h1>
                <Badge variant="secondary" className="tabular-nums">
                  {environments.length} {environments.length === 1 ? 'env' : 'envs'}
                </Badge>
                <Badge variant="secondary" className="tabular-nums">
                  {allRows.length} {allRows.length === 1 ? 'key' : 'keys'}
                </Badge>
                {appMetadata.owner ? (
                  <Badge variant="outline" className="text-fg-muted">
                    Owner: {appMetadata.owner}
                  </Badge>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                {appMetadata.description ? (
                  <span>{appMetadata.description}</span>
                ) : (
                  <span className="text-fg-subtle">
                    Multi-environment KV v2 secret matrix with atomic check-and-set commits.
                  </span>
                )}
                {appMetadata.tags.map((tag) => (
                  <Badge key={tag} variant="default" className="px-1.5 py-0 text-[10px]">
                    #{tag}
                  </Badge>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMetadataDefaultEnv(undefined)
                    setMetadataTarget({ mode: 'app' })
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-fg-subtle transition-colors hover:text-accent"
                >
                  <Tag className="size-3" />
                  {appMetadata.owner || appMetadata.description ? 'Edit metadata' : 'Add metadata'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="default"
                size="sm"
                onClick={() => setAddSecretOpen(true)}
                disabled={environments.length === 0}
              >
                <Plus className="size-3.5" />
                <span>Add Secret</span>
                <Kbd className="hidden border-accent-fg/20 bg-accent-fg/15 text-accent-fg shadow-none sm:inline-flex">
                  ⌘N
                </Kbd>
              </Button>

              <Button variant="secondary" size="sm" onClick={() => setAddEnvOpen(true)}>
                <FolderPlus className="size-3.5" />
                Add Env
              </Button>

              <Button
                variant="secondary"
                size="sm"
                disabled={environments.length < 2}
                onClick={() =>
                  onOpenPromote({
                    environments: [...environments],
                    secretsByEnv,
                    versionsByEnv,
                    capabilitiesByEnv,
                    defaultSourceEnv: environments[0],
                    defaultTargetEnv: environments[1],
                  })
                }
              >
                <ArrowUpRight className="size-3.5" />
                Promote
              </Button>

              <Button
                variant="secondary"
                size="sm"
                disabled={environments.length === 0}
                onClick={() =>
                  onOpenImport({
                    environments: [...environments],
                    secretsByEnv,
                    versionsByEnv,
                    capabilitiesByEnv,
                    defaultEnv:
                      environments.find((env) => capabilitiesByEnv[env]?.canWrite) ??
                      environments[0],
                  })
                }
              >
                <Upload className="size-3.5" />
                <span>Import</span>
                <Kbd className="hidden sm:inline-flex">⌘I</Kbd>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={toggleRevealAll}
                title="Toggle Reveal / Mask All (⌘⇧R)"
              >
                {revealAll ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                <span>{revealAll ? 'Mask All' : 'Reveal All'}</span>
              </Button>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void handleRefreshAll()}
                      disabled={isFetchingAny}
                    />
                  }
                >
                  <RefreshCw className={cn('size-3.5', isFetchingAny && 'animate-spin')} />
                </TooltipTrigger>
                <TooltipContent>Refresh from OpenBao</TooltipContent>
              </Tooltip>
            </div>
          </div>

          {/* Filter & View Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-hairline pt-3">
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Filter keys, descriptions, tags…"
                  className="flex h-8 w-full rounded-lg border border-hairline bg-canvas/80 py-1.5 pr-12 pl-8 text-xs text-fg shadow-xs transition-colors placeholder:text-fg-subtle focus-visible:border-accent/70 focus-visible:ring-2 focus-visible:ring-accent/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
                {searchDraft ? (
                  <button
                    type="button"
                    onClick={() => setSearchDraft('')}
                    aria-label="Clear filter"
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-fg-subtle hover:text-fg"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : (
                  <Kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
                    /
                  </Kbd>
                )}
              </div>

              {/* Diff Filter Segmented Control */}
              <div className="inline-flex items-center rounded-lg border border-hairline bg-canvas/70 p-0.5 text-xs">
                {(
                  [
                    { value: 'all', label: 'All', count: allRows.length },
                    { value: 'differs', label: 'Differs', count: differsCount },
                    { value: 'missing', label: 'Missing', count: missingCount },
                  ] as const
                ).map((item) => {
                  const active = activeDiffFilter === item.value
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() =>
                        onSearchChange((prev) => ({
                          ...prev,
                          diff: item.value === 'all' ? undefined : item.value,
                        }))
                      }
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                        active
                          ? 'bg-surface-elevated text-fg shadow-xs'
                          : 'text-fg-muted hover:text-fg',
                      )}
                    >
                      <span>{item.label}</span>
                      <span
                        className={cn(
                          'rounded px-1 font-mono text-[10px] tabular-nums',
                          item.value === 'differs' && item.count > 0
                            ? 'bg-warning/15 text-warning'
                            : item.value === 'missing' && item.count > 0
                              ? 'bg-danger/15 text-danger'
                              : 'bg-surface text-fg-subtle',
                        )}
                      >
                        {item.count}
                      </span>
                    </button>
                  )
                })}
              </div>

              {/* Active Tag Filter Chips */}
              {allTags.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-hairline bg-canvas/70 px-2.5 text-xs font-medium text-fg-muted transition-colors hover:border-hairline-strong hover:text-fg">
                    <SlidersHorizontal className="size-3.5" />
                    <span>{search.tag ? `#${search.tag}` : 'Tag'}</span>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-44">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Filter by tag</DropdownMenuLabel>
                      <DropdownMenuItem
                        onClick={() => onSearchChange((prev) => ({ ...prev, tag: undefined }))}
                      >
                        All tags
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {allTags.map((tag) => (
                        <DropdownMenuItem
                          key={tag}
                          onClick={() =>
                            onSearchChange((prev) => ({
                              ...prev,
                              tag: prev.tag === tag ? undefined : tag,
                            }))
                          }
                        >
                          <span className="flex-1">#{tag}</span>
                          {search.tag === tag ? <Check className="size-3.5 text-accent" /> : null}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}

              {hasActiveFilters ? (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setSearchDraft('')
                    onSearchChange((prev) => ({
                      ...prev,
                      q: undefined,
                      diff: undefined,
                      tag: undefined,
                    }))
                  }}
                  className="text-fg-subtle hover:text-fg"
                >
                  Reset filters
                </Button>
              ) : null}
            </div>

            {/* Column Visibility Toggle */}
            {environments.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-hairline bg-canvas/70 px-2.5 text-xs font-medium text-fg-muted transition-colors hover:border-hairline-strong hover:text-fg">
                  <Columns3 className="size-3.5" />
                  <span>
                    Columns ({visibleEnvColumnsCount}/{environments.length})
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Visible Environments</DropdownMenuLabel>
                    {table
                      .getAllLeafColumns()
                      .filter((col) => col.getCanHide())
                      .map((col) => {
                        const envName = col.id.replace(/^env:/, '')
                        return (
                          <DropdownMenuCheckboxItem
                            key={col.id}
                            checked={col.getIsVisible()}
                            onCheckedChange={(checked) => col.toggleVisibility(Boolean(checked))}
                          >
                            {envName}
                          </DropdownMenuCheckboxItem>
                        )
                      })}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>

        {/* Error state for env list */}
        {envListQuery.isError ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-danger/35 bg-danger/10 p-4 text-xs text-danger">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="size-4 shrink-0" />
              <span>
                {envListQuery.error instanceof Error
                  ? envListQuery.error.message
                  : 'Failed to list environments from OpenBao'}
              </span>
            </div>
            <Button variant="secondary" size="xs" onClick={() => void envListQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : null}

        {/* Matrix Surface */}
        {isInitialLoading ? (
          <div className="overflow-hidden rounded-2xl border border-hairline bg-surface/80">
            <div className="border-b border-hairline bg-surface-elevated/60 px-4 py-3">
              <div className="h-4 w-56 animate-pulse rounded bg-surface-hover" />
            </div>
            <div className="divide-y divide-hairline">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 px-4 py-4">
                  <div className="h-4 w-48 animate-pulse rounded bg-surface-elevated" />
                  <div className="h-4 flex-1 animate-pulse rounded bg-surface-elevated/70" />
                  <div className="h-4 flex-1 animate-pulse rounded bg-surface-elevated/70" />
                  <div className="h-4 flex-1 animate-pulse rounded bg-surface-elevated/70" />
                </div>
              ))}
            </div>
          </div>
        ) : environments.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-hairline-strong bg-surface/60 px-6 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl border border-accent/30 bg-accent-soft text-accent">
              <FolderPlus className="size-5" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-base font-semibold text-fg">No environments under {app}</h2>
              <p className="text-xs leading-relaxed text-fg-muted">
                Create your first environment (such as{' '}
                <span className="font-mono">development</span>,{' '}
                <span className="font-mono">staging</span>, or{' '}
                <span className="font-mono">production</span>) to start managing secrets in the
                multi-environment matrix.
              </p>
            </div>
            <Button variant="default" onClick={() => setAddEnvOpen(true)}>
              <FolderPlus className="size-4" />
              Create First Environment
            </Button>
          </div>
        ) : allRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-hairline-strong bg-surface/60 px-6 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl border border-accent/30 bg-accent-soft text-accent">
              <KeyRound className="size-5" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-base font-semibold text-fg">No secret keys yet</h2>
              <p className="text-xs leading-relaxed text-fg-muted">
                Add your first secret key across{' '}
                <span className="font-mono text-fg">{environments.join(', ')}</span> or import an
                existing <span className="font-mono">.env</span> / JSON file.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="default" onClick={() => setAddSecretOpen(true)}>
                <Plus className="size-4" />
                Add Secret
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  onOpenImport({
                    environments: [...environments],
                    secretsByEnv,
                    versionsByEnv,
                    capabilitiesByEnv,
                    defaultEnv:
                      environments.find((env) => capabilitiesByEnv[env]?.canWrite) ??
                      environments[0],
                  })
                }
              >
                <Upload className="size-4" />
                Import .env / JSON
              </Button>
            </div>
          </div>
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-hairline bg-surface/90 shadow-sm">
            <div
              ref={scrollContainerRef}
              className="relative max-h-[calc(100vh-290px)] min-h-[360px] flex-1 overflow-auto"
            >
              <div style={{ minWidth: `${minTableWidth}px` }}>
                {/* Sticky Header Row */}
                {table.getHeaderGroups().map((headerGroup) => (
                  <div
                    key={headerGroup.id}
                    role="row"
                    className="sticky top-0 z-30 grid border-b border-hairline-strong bg-surface-elevated/95 backdrop-blur-md"
                    style={{ gridTemplateColumns }}
                  >
                    {headerGroup.headers.map((header, colIdx) => {
                      const isStickyKey = colIdx === 0
                      return (
                        <div
                          key={header.id}
                          role="columnheader"
                          className={cn(
                            'border-r border-hairline last:border-r-0',
                            isStickyKey &&
                              'sticky left-0 z-40 border-r-hairline-strong bg-surface-elevated shadow-[6px_0_14px_-6px_rgba(0,0,0,0.45)]',
                          )}
                        >
                          <table.FlexRender header={header} />
                        </div>
                      )
                    })}
                  </div>
                ))}

                {/* Virtualized Body Rows */}
                {rows.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
                    <p className="text-sm font-medium text-fg">
                      No secrets match your current filters
                    </p>
                    <p className="text-xs text-fg-muted">
                      Try clearing the search query or switching back to All keys.
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="mt-2"
                      onClick={() => {
                        setSearchDraft('')
                        onSearchChange((prev) => ({
                          ...prev,
                          q: undefined,
                          diff: undefined,
                          tag: undefined,
                        }))
                      }}
                    >
                      Reset Filters
                    </Button>
                  </div>
                ) : (
                  <div
                    role="rowgroup"
                    className="relative"
                    style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
                  >
                    {virtualRows.map((virtualRow) => {
                      const row = rows[virtualRow.index]
                      if (!row) return null
                      const rowStyle: CSSProperties = {
                        gridTemplateColumns,
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }

                      return (
                        <div
                          key={row.id}
                          role="row"
                          style={rowStyle}
                          className={cn(
                            'group/row absolute top-0 left-0 grid w-full border-b border-hairline/80 transition-colors hover:bg-surface-hover/40',
                            virtualRow.index % 2 === 1 ? 'bg-canvas/25' : 'bg-transparent',
                          )}
                        >
                          {row.getVisibleCells().map((cell, colIdx) => {
                            const isStickyKey = colIdx === 0
                            return (
                              <div
                                key={cell.id}
                                role="cell"
                                className={cn(
                                  'min-w-0 border-r border-hairline/75 last:border-r-0',
                                  isStickyKey &&
                                    'sticky left-0 z-20 border-r-hairline-strong bg-surface shadow-[6px_0_14px_-6px_rgba(0,0,0,0.4)] group-hover/row:bg-surface-elevated',
                                )}
                              >
                                <table.FlexRender cell={cell} />
                              </div>
                            )
                          })}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Subtle Footer Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-surface-elevated/50 px-4 py-2 text-[11px] text-fg-subtle">
              <div className="flex items-center gap-3 tabular-nums">
                <span>
                  Showing <strong className="text-fg">{rows.length}</strong> of{' '}
                  <strong className="text-fg">{allRows.length}</strong> keys
                </span>
                <span className="hidden items-center gap-1 sm:inline-flex">
                  <span className="size-1.5 rounded-full bg-success" />
                  Synced
                </span>
                <span className="hidden items-center gap-1 sm:inline-flex">
                  <span className="size-1.5 rounded-full bg-warning" />
                  Differs ({differsCount})
                </span>
                <span className="hidden items-center gap-1 sm:inline-flex">
                  <span className="size-1.5 rounded-full bg-danger" />
                  Missing ({missingCount})
                </span>
              </div>
              <div className="hidden items-center gap-3 md:flex">
                <span className="inline-flex items-center gap-1">
                  <Kbd>/</Kbd> Filter
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>⌘⇧R</Kbd> Reveal
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>⌘N</Kbd> New key
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>⌘S</Kbd> Commit
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Staged Changes Floating Dock + Commit Review + CAS Conflict Resolution */}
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
          onDiscardEnv={handleDiscardEnv}
          onRemoveStagedKey={handleRevertCell}
          onEnvCommitted={handleEnvCommitted}
          onReloadLatest={handleReloadLatest}
        />

        {/* Add Secret Dialog */}
        <AddSecretDialog
          open={addSecretOpen}
          onOpenChange={setAddSecretOpen}
          environments={environments}
          capabilitiesByEnv={capabilitiesByEnv}
          existingKeys={existingKeysSet}
          onStageSecret={({ key, valuesByEnv }) => {
            const count = Object.keys(valuesByEnv).length
            setStaged((prev) => {
              let next = prev
              for (const [env, val] of Object.entries(valuesByEnv)) {
                next = setStagedCellValue(next, env, key, val, secretsByEnv[env]?.[key])
              }
              return next
            })
            toast.success(
              `Staged "${key}" in ${count} ${count === 1 ? 'environment' : 'environments'}`,
            )
          }}
        />

        {/* Add Environment Dialog */}
        <AddEnvDialog
          open={addEnvOpen}
          onOpenChange={setAddEnvOpen}
          mount={mount}
          app={app}
          existingEnvironments={environments}
          secretsByEnv={secretsByEnv}
        />

        {/* Multiline / JSON Rich Value Editor Dialog */}
        <RichValueDialog
          target={richEditorTarget}
          onClose={() => setRichEditorTarget(null)}
          onSave={(env, key, value) => handleStageCell(env, key, value)}
        />

        {/* Key / App Metadata Drawer */}
        <MetadataDrawer
          open={Boolean(metadataTarget)}
          onOpenChange={handleCloseMetadataDrawer}
          mount={mount}
          app={app}
          target={metadataTarget}
          environments={environments}
          metadataByEnv={metadataByEnv}
          capabilitiesByEnv={capabilitiesByEnv}
          defaultEnv={metadataDefaultEnv}
        />
      </div>
    </TooltipProvider>
  )
}
