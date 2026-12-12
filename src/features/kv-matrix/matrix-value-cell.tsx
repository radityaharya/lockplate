import { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  CircleDot,
  Copy,
  Download,
  Eye,
  EyeOff,
  History,
  Lock,
  Maximize2,
  Plus,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { envDotClass, envRuleClass } from '@/components/layout/page'
import { cn } from '@/lib/utils'
import type { DraftRowProps, EnvHeaderCellProps, MatrixValueCellProps } from './matrix-table-types'
import { MASK } from './matrix-table-types'
import { SecretGeneratorPopover } from './secret-generator-popover'

export function MatrixValueCell({
  row,
  env,
  cell,
  caps,
  isRevealed,
  revealOnHover,
  isEditing,
  onToggleReveal,
  onStartEdit,
  onCancelEdit,
  onStage,
  onRevert,
  onOpenDetail,
}: MatrixValueCellProps) {
  const [peek, setPeek] = useState(false)
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    if (cell.effectiveValue === undefined) return
    try {
      await navigator.clipboard.writeText(cell.effectiveValue)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
      toast.success(`Copied ${row.key} (${env})`)
    } catch {
      toast.error('Clipboard access denied')
    }
  }

  // Staged cells are signalled by the tint alone; a dot pinned to the far
  // right edge reads as detached from the value.
  const stagedTint = cell.isDirty ? 'bg-warning/10' : ''

  if (!caps.canRead) {
    return (
      <div
        className={cn(
          'relative flex h-full min-w-0 items-center gap-1.5 border-r border-hairline px-3 text-2xs text-fg-subtle',
          stagedTint,
        )}
      >
        <Lock className="size-3 shrink-0" /> <span className="truncate">No read access</span>
      </div>
    )
  }

  if (cell.isDeleted) {
    return (
      <div className="relative flex h-full min-w-0 items-center justify-between gap-2 border-r border-hairline bg-danger/10 px-3">
        <span className="min-w-0 truncate font-mono text-xs text-fg-subtle line-through">
          {cell.value ? MASK : 'removed'}
        </span>
        <Button variant="ghost" size="xs" onClick={onRevert}>
          <Undo2 /> Undo
        </Button>
      </div>
    )
  }

  if (!cell.exists && !isEditing) {
    return (
      <div
        className={cn(
          'group/cell relative flex h-full min-w-0 items-center gap-2 border-r border-hairline px-3',
          stagedTint,
        )}
      >
        <span className="text-sm text-fg-subtle">—</span>
        {caps.canWrite ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => (row.valueType === 'boolean' ? onStage('false') : onStartEdit())}
            className="opacity-0 transition-opacity group-hover/cell:opacity-100"
          >
            <Plus /> Set
          </Button>
        ) : null}
      </div>
    )
  }

  if (row.valueType === 'boolean' && !isEditing) {
    const isTrue = cell.effectiveValue?.trim().toLowerCase() === 'true'
    return (
      <div
        className={cn(
          'group/cell relative flex h-full min-w-0 items-center justify-between gap-2 border-r border-hairline px-3',
          stagedTint,
        )}
      >
        <span className="flex items-center gap-2">
          <Switch
            size="sm"
            checked={isTrue}
            disabled={!caps.canWrite}
            onCheckedChange={(c) => caps.canWrite && onStage(c ? 'true' : 'false')}
            aria-label={`Toggle ${row.key} in ${env}`}
          />
          <span className="font-mono text-sm text-fg">{isTrue ? 'true' : 'false'}</span>
        </span>
        <span className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/cell:opacity-100 focus-within:opacity-100">
          {!caps.canWrite ? (
            <Lock className="size-3 text-fg-subtle" aria-label="Read-only" />
          ) : null}
          <Button variant="ghost" size="icon-sm" onClick={() => void copy()} title="Copy value">
            {copied ? <Check /> : <Copy />}
          </Button>
          {cell.isDirty ? (
            <Button variant="ghost" size="icon-sm" onClick={onRevert} title="Revert staged edit">
              <Undo2 />
            </Button>
          ) : null}
          {caps.canWrite ? (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onStage(null)}
              title="Stage deletion"
              className="hover:text-danger"
            >
              <Trash2 />
            </Button>
          ) : null}
        </span>
      </div>
    )
  }

  if (isEditing) {
    return (
      <InlineEditor
        initialValue={cell.effectiveValue ?? ''}
        onCommit={(v) => {
          onStage(v)
          onCancelEdit()
        }}
        onCancel={onCancelEdit}
        onExpand={onOpenDetail}
      />
    )
  }

  const effective = cell.effectiveValue ?? ''
  const showPlain = isRevealed || (revealOnHover && peek)
  const isRich = row.valueType === 'json' || row.valueType === 'multiline'
  const openEditor = () => {
    if (!caps.canWrite) return
    if (isRich) onOpenDetail()
    else onStartEdit()
  }

  return (
    <div
      className={cn(
        'group/cell relative flex h-full min-w-0 items-center gap-1 border-r border-hairline px-3',
        stagedTint,
      )}
      onMouseEnter={() => revealOnHover && setPeek(true)}
      onMouseLeave={() => setPeek(false)}
    >
      <button
        type="button"
        onClick={openEditor}
        disabled={!caps.canWrite}
        title={
          caps.canWrite
            ? cell.inheritedFrom
              ? `Inherited from shared/${cell.inheritedFrom} — click to override locally`
              : cell.isOverridden
                ? 'Local override of shared key — click to edit'
                : isRich
                  ? 'Open detail editor'
                  : 'Edit inline'
            : 'Read-only environment'
        }
        className={cn(
          'min-w-0 flex-1 truncate text-left font-mono text-sm',
          showPlain ? (cell.inheritedFrom ? 'text-fg-muted italic' : 'text-fg') : 'text-fg-subtle',
          caps.canWrite ? 'cursor-text' : 'cursor-default',
          effective === '' && showPlain && 'text-fg-subtle',
        )}
      >
        {effective === '' ? '(empty)' : showPlain ? effective.replace(/\s+/g, ' ') : MASK}
      </button>
      {cell.isOverridden ? (
        <span
          className="shrink-0 font-mono text-2xs text-fg-subtle group-hover/cell:hidden"
          title="Locally overrides shared bundle"
        >
          override
        </span>
      ) : null}
      <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/cell:opacity-100 focus-within:opacity-100">
        {!caps.canWrite ? <Lock className="size-3 text-fg-subtle" aria-label="Read-only" /> : null}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggleReveal}
          title={isRevealed ? 'Mask value' : 'Reveal value'}
        >
          {showPlain ? <EyeOff /> : <Eye />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => void copy()} title="Copy value">
          {copied ? <Check /> : <Copy />}
        </Button>
        {caps.canWrite ? (
          <Button variant="ghost" size="icon-sm" onClick={openEditor} title="Edit value">
            <Maximize2 className="rotate-90" />
          </Button>
        ) : null}
        {cell.isDirty ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onRevert}
            title="Revert staged edit"
            className="text-warning"
          >
            <Undo2 />
          </Button>
        ) : null}
        {caps.canWrite && !cell.inheritedFrom ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onStage(null)}
            title={
              cell.isOverridden ? 'Revert local override back to shared value' : 'Stage deletion'
            }
            className={cell.isOverridden ? 'text-fg-muted hover:text-fg' : 'hover:text-danger'}
          >
            {cell.isOverridden ? <Undo2 /> : <Trash2 />}
          </Button>
        ) : null}
      </span>
    </div>
  )
}

export function InlineEditor({
  initialValue,
  onCommit,
  onCancel,
  onExpand,
}: {
  initialValue: string
  onCommit: (v: string) => void
  onCancel: () => void
  onExpand: () => void
}) {
  const [draft, setDraft] = useState(initialValue)
  const committedRef = useRef(false)
  const commit = () => {
    if (committedRef.current) return
    committedRef.current = true
    onCommit(draft)
  }
  return (
    <div className="flex h-full min-w-0 items-center gap-1 border-r border-hairline bg-surface px-1.5">
      <Input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.shiftKey) {
            e.preventDefault()
            committedRef.current = true
            onExpand()
          } else if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            committedRef.current = true
            onCancel()
          }
        }}
        className="h-7 min-w-0 flex-1 border-accent/50 bg-canvas px-2 font-mono text-xs"
        placeholder="Secret value…"
      />
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={commit}
        title="Stage (Enter)"
        className="text-accent"
      >
        <Check />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          committedRef.current = true
          onCancel()
        }}
        title="Cancel (Esc)"
      >
        <X />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onExpand}
        title="Expand (Shift+Enter)"
      >
        <Maximize2 className="rotate-90" />
      </Button>
    </div>
  )
}

export function EnvHeaderCell({
  env,
  version,
  caps,
  stagedCount,
  draftOpen,
  onCopyEnv,
  onDownloadEnv,
  onViewHistory,
  onCompareWith,
  onRename,
  onDeleteEnv,
  allEnvs,
}: EnvHeaderCellProps) {
  const canRead = caps?.canRead ?? false
  void draftOpen
  return (
    <div
      className={cn(
        'relative flex h-full min-w-0 items-center gap-1.5 border-t-2 border-r border-hairline px-3',
        envRuleClass(env),
      )}
    >
      {!canRead ? (
        <Lock className="size-3.5 shrink-0 text-fg-subtle" aria-label="No read access" />
      ) : stagedCount > 0 ? (
        <CircleDot className="size-3.5 shrink-0 text-warning" aria-label="Has staged edits" />
      ) : null}
      <span className="truncate text-sm font-medium text-fg">{env}</span>
      <span className="font-mono text-2xs text-fg-subtle tabular-nums">v{version}</span>
      <span className="ml-auto">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${env} actions`}
                className="text-fg-subtle"
              />
            }
          >
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{env}</DropdownMenuLabel>
              <DropdownMenuItem onClick={onCopyEnv} disabled={!canRead}>
                <Copy /> Copy as .env
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onDownloadEnv} disabled={!canRead}>
                <Download /> Download .env
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onViewHistory}>
                <History /> View history
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Compare with…</DropdownMenuLabel>
              {allEnvs
                .filter((e) => e !== env)
                .map((other) => (
                  <DropdownMenuItem key={other} onClick={() => onCompareWith(other)}>
                    <span className={cn('size-1.5 rounded-full', envDotClass(other))} /> {other}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={onRename}>Rename in Settings</DropdownMenuItem>
              <DropdownMenuItem destructive onClick={onDeleteEnv}>
                <Trash2 /> Delete environment
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </div>
  )
}

export function DraftRow({
  initialValue,
  onConsumedInitial,
  envs,
  capabilitiesByEnv,
  existingKeys,
  scope,
  gridTemplate,
  onCancel,
  onStage,
}: DraftRowProps) {
  const [key, setKey] = useState('')
  const [values, setValues] = useState<Record<string, string>>(() =>
    initialValue && envs[0] ? { [envs[0]]: initialValue } : {},
  )
  useEffect(() => {
    if (initialValue) onConsumedInitial?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(envs.map((e) => [e, true])),
  )
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    const trimmed = key.trim()
    const scopedKey = scope ? `${scope}/${trimmed}` : trimmed
    if (!trimmed) return setError('Enter a key name.')
    if (/\s/.test(trimmed)) return setError('Key names cannot contain spaces.')
    if (existingKeys.has(scopedKey)) return setError(`"${scopedKey}" already exists.`)
    const stagedValues: Record<string, string> = {}
    for (const env of envs) {
      if (!enabled[env]) continue
      if (capabilitiesByEnv[env] && !capabilitiesByEnv[env].canWrite) continue
      stagedValues[env] = values[env] ?? ''
    }
    if (Object.keys(stagedValues).length === 0)
      return setError('Enable at least one writable environment.')
    onStage(scopedKey, stagedValues)
  }

  return (
    <div className="border-b border-hairline bg-surface-elevated">
      <div className="grid h-12 items-center" style={{ gridTemplateColumns: gridTemplate }}>
        <span className="flex items-center justify-center text-2xs text-fg-subtle">new</span>
        <span className="sticky left-12 flex items-center gap-1.5 border-r border-hairline-strong bg-surface-elevated px-3">
          <Input
            autoFocus
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit()
              if (e.key === 'Escape') onCancel()
            }}
            placeholder="KEY_NAME"
            className="h-7 font-mono text-xs"
            aria-label="New key name"
          />
          <Button size="sm" onClick={submit}>
            Stage
          </Button>
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Esc
          </Button>
        </span>
        {envs.map((env) => (
          <span
            key={env}
            className="flex min-w-0 items-center gap-1 border-r border-hairline px-2 last:border-r-0"
          >
            <Checkbox
              checked={Boolean(enabled[env])}
              onCheckedChange={(c) => setEnabled((p) => ({ ...p, [env]: Boolean(c) }))}
              aria-label={`Include ${env}`}
            />
            <Input
              value={values[env] ?? ''}
              disabled={!enabled[env]}
              onChange={(e) => setValues((p) => ({ ...p, [env]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit()
                if (e.key === 'Escape') onCancel()
              }}
              placeholder={`Value in ${env}`}
              className="h-7 min-w-0 flex-1 font-mono text-xs"
              aria-label={`Value in ${env}`}
            />
            <SecretGeneratorPopover
              align="end"
              triggerSize="icon-sm"
              onApply={(v) => setValues((p) => ({ ...p, [env]: v }))}
            />
          </span>
        ))}
      </div>
      {error ? <p className="px-3 pb-2 text-xs text-danger">{error}</p> : null}
    </div>
  )
}
