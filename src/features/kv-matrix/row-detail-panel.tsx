import { envDotClass } from '@/components/layout/page'
import { useMemo, useState } from 'react'
import { Braces, Copy, Eye, EyeOff, FileCode2, Link2, ToggleLeft, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { secretValueTypeSchema, type SecretValueType } from '@/lib/openbao/metadata'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { cn, formatRelativeTime } from '@/lib/utils'
import { saveKeyUiMetadata } from './metadata-panel'
import type { EnvCapabilities, SecretMatrixRow } from './matrix-builder'
import { SecretGeneratorPopover } from './secret-generator-popover'

export interface RowDetailPanelProps {
  mount: string
  app: string
  row: SecretMatrixRow
  environments: readonly string[]
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  onStageValue: (env: string, key: string, value: string | null) => void
  onDeleteKey: (row: SecretMatrixRow) => void
  onViewHistory: (env: string) => void
  onClose: () => void
  invalidateEnv: (env: string) => Promise<void> | void
  focusEnv?: string
}

const TYPE_OPTIONS: Array<{ value: SecretValueType; label: string; icon: typeof Braces }> = [
  { value: 'string', label: 'String', icon: FileCode2 },
  { value: 'boolean', label: 'Boolean', icon: ToggleLeft },
  { value: 'url', label: 'URL', icon: Link2 },
  { value: 'json', label: 'JSON', icon: Braces },
  { value: 'multiline', label: 'Multiline', icon: FileCode2 },
]

function mask(value: string): string {
  return value.length === 0 ? '(empty)' : '•'.repeat(12)
}

export function RowDetailPanel({
  mount,
  app,
  row,
  environments,
  secretsByEnv: _secretsByEnv,
  versionsByEnv,
  metadataByEnv,
  capabilitiesByEnv,
  onStageValue,
  onDeleteKey,
  onViewHistory,
  onClose,
  invalidateEnv,
  focusEnv,
}: RowDetailPanelProps) {
  const client = useOpenBaoClient()
  const [description, setDescription] = useState(row.description)
  const [tags, setTags] = useState<string[]>(row.tags)
  const [tagDraft, setTagDraft] = useState('')
  const [valueType, setValueType] = useState<SecretValueType>(row.valueType)
  const [savingMeta, setSavingMeta] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [duplicateTo, setDuplicateTo] = useState('')
  const [revealedEnvs, setRevealedEnvs] = useState<Record<string, boolean>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [descFocused, setDescFocused] = useState(false)

  const canWriteMeta = environments.some((env) => capabilitiesByEnv[env]?.canWriteMeta)
  const metaDirty =
    description !== row.description ||
    valueType !== row.valueType ||
    tags.length !== row.tags.length ||
    tags.some((t, i) => t !== row.tags[i])

  const lastChanged = useMemo(() => {
    let best: { env: string; version: number; time: string | null } | null = null
    for (const env of environments) {
      const meta = metadataByEnv[env]
      if (!meta) continue
      const current = String(meta.current_version)
      const time = meta.versions?.[current]?.created_time ?? meta.updated_time ?? null
      if (!best || (time && (!best.time || time > best.time))) {
        best = { env, version: meta.current_version, time }
      }
    }
    return best
  }, [environments, metadataByEnv])

  const addTag = (raw: string) => {
    const parts = raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    if (parts.length === 0) return
    setTags((prev) => [...new Set([...prev, ...parts.filter((p) => p.length <= 32)])].slice(0, 12))
    setTagDraft('')
  }

  const saveMeta = async () => {
    setSavingMeta(true)
    try {
      const n = await saveKeyUiMetadata(
        {
          client,
          mount,
          app,
          environments,
          metadataByEnv,
          capabilitiesByEnv,
          invalidate: invalidateEnv,
        },
        row.key,
        { description, tags, valueType },
      )
      if (n === 0) toast.error('No writable metadata path. Your token lacks metadata update.')
      else toast.success(`Saved metadata for ${row.key}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save metadata')
    } finally {
      setSavingMeta(false)
    }
  }

  const jsonError = (env: string) => {
    if (valueType !== 'json') return null
    const text = drafts[env] ?? row.cells[env]?.effectiveValue ?? ''
    if (!text.trim()) return null
    try {
      JSON.parse(text)
      return null
    } catch (err) {
      return err instanceof Error ? err.message : 'Invalid JSON'
    }
  }

  return (
    <div className="border-t border-hairline bg-canvas px-4 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-mono text-sm font-medium text-fg">{row.key}</p>
          {lastChanged ? (
            <p className="mt-0.5 text-xs text-fg-subtle">
              Last changed v{lastChanged.version} in {lastChanged.env}
              {lastChanged.time ? ` · ${formatRelativeTime(lastChanged.time)}` : ''}
            </p>
          ) : null}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close details">
          <X />
        </Button>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`desc-${row.key}`}>Description</Label>
            <Textarea
              id={`desc-${row.key}`}
              rows={descFocused ? 3 : 1}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onFocus={() => setDescFocused(true)}
              onBlur={() => setDescFocused(false)}
              disabled={!canWriteMeta}
              placeholder="What this secret is for…"
              className={cn(!descFocused && 'h-8 min-h-8 resize-none overflow-hidden')}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Value type</Label>
            <Select
              value={valueType}
              onValueChange={(v) => {
                const parsed = secretValueTypeSchema.safeParse(v)
                if (parsed.success) setValueType(parsed.data)
              }}
              disabled={!canWriteMeta}
            >
              <SelectTrigger>
                <SelectValue>{TYPE_OPTIONS.find((o) => o.value === valueType)?.label}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {TYPE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-fg-subtle">Auto-detected unless overridden here.</p>
          </div>
          <div className="space-y-1.5">
            <Label>Tags</Label>
            <div className="flex gap-1.5">
              <Input
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault()
                    addTag(tagDraft)
                  }
                }}
                placeholder="Add tag, Enter"
                disabled={!canWriteMeta}
                className="h-8"
              />
              {canWriteMeta && tagDraft.trim() ? (
                <Button variant="secondary" size="sm" onClick={() => addTag(tagDraft)}>
                  Add
                </Button>
              ) : null}
            </div>
            {tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex h-6 items-center gap-1 rounded-sm bg-surface-hover px-1.5 text-xs text-fg-muted"
                  >
                    {tag}
                    {canWriteMeta ? (
                      <button
                        type="button"
                        aria-label={`Remove ${tag}`}
                        onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                        className="cursor-pointer text-fg-subtle hover:text-fg"
                      >
                        <X className="size-3" />
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          {metaDirty || savingMeta ? (
            <div className="flex items-center gap-2 pt-1">
              <Button
                size="sm"
                onClick={() => void saveMeta()}
                disabled={!canWriteMeta || savingMeta}
              >
                {savingMeta ? 'Saving…' : 'Save metadata'}
              </Button>
            </div>
          ) : !canWriteMeta ? (
            <p className="pt-1 text-xs text-fg-subtle">Metadata is read-only for your token.</p>
          ) : null}
        </div>

        <div className="flex flex-col">
          {environments.map((env, envIdx) => {
            const caps = capabilitiesByEnv[env]
            const cell = row.cells[env]
            const current = drafts[env] ?? cell?.effectiveValue ?? ''
            const revealed = Boolean(revealedEnvs[env])
            const dirty = drafts[env] !== undefined && drafts[env] !== (cell?.value ?? '')
            const err = jsonError(env)
            return (
              <div
                key={env}
                className={cn(
                  'group/env flex flex-col gap-2 pt-3 pb-4',
                  envIdx > 0 && 'border-t border-hairline',
                )}
              >
                <div className="flex h-7 items-center gap-2">
                  <span className={cn('size-1.5 rounded-full', envDotClass(env))} />
                  <span className="text-sm font-medium">{env}</span>
                  <span className="font-mono text-2xs text-fg-subtle tabular-nums">
                    v{versionsByEnv[env] ?? 0}
                  </span>
                  {cell?.isDirty ? <span className="text-2xs text-warning">staged</span> : null}
                  <span className="ml-auto flex items-center gap-1 opacity-0 transition-opacity group-hover/env:opacity-100 focus-within:opacity-100">
                    <Button variant="ghost" size="sm" onClick={() => onViewHistory(env)}>
                      History
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Reveal ${env} value`}
                      onClick={() => setRevealedEnvs((p) => ({ ...p, [env]: !p[env] }))}
                    >
                      {revealed ? <EyeOff /> : <Eye />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Copy ${env} value`}
                      disabled={!cell?.exists}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(cell?.effectiveValue ?? '')
                          toast.success(`Copied ${row.key} (${env})`)
                        } catch {
                          toast.error('Clipboard access denied')
                        }
                      }}
                    >
                      <Copy />
                    </Button>
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {!caps?.canRead ? (
                    <p className="text-xs text-fg-subtle">No read access in {env}.</p>
                  ) : valueType === 'boolean' ? (
                    <div className="flex items-center gap-2.5">
                      <Switch
                        size="sm"
                        checked={current.trim().toLowerCase() === 'true'}
                        disabled={!caps?.canWrite}
                        onCheckedChange={(checked) =>
                          onStageValue(env, row.key, checked ? 'true' : 'false')
                        }
                      />
                      <span className="font-mono text-sm">
                        {current.trim().toLowerCase() === 'true' ? 'true' : 'false'}
                      </span>
                    </div>
                  ) : (
                    <>
                      {!revealed ? (
                        <button
                          type="button"
                          onClick={() => setRevealedEnvs((p) => ({ ...p, [env]: true }))}
                          className="flex h-8 w-full cursor-pointer items-center rounded-md border border-hairline bg-canvas px-2.5 text-left font-mono text-sm text-fg-subtle hover:border-hairline-strong"
                          title="Click to reveal"
                        >
                          {cell?.exists ? mask(current) : `Not set in ${env}`}
                        </button>
                      ) : (
                        <Textarea
                          value={current}
                          onChange={(e) => setDrafts((p) => ({ ...p, [env]: e.target.value }))}
                          onFocus={() => setRevealedEnvs((p) => ({ ...p, [env]: true }))}
                          readOnly={!revealed || !caps?.canWrite}
                          autoFocus={focusEnv === env}
                          rows={
                            current.includes('\n') ||
                            valueType === 'json' ||
                            valueType === 'multiline'
                              ? 5
                              : 1
                          }
                          className="bg-canvas font-mono text-sm"
                          placeholder={cell?.exists ? '' : `Not set in ${env}`}
                        />
                      )}
                      {err ? <p className="font-mono text-2xs text-danger">{err}</p> : null}
                      {dirty || revealed ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={!caps?.canWrite || !dirty || Boolean(err)}
                            onClick={() => {
                              onStageValue(env, row.key, drafts[env] ?? '')
                              setDrafts((p) => ({ ...p, [env]: undefined as never }))
                            }}
                          >
                            Stage value
                          </Button>
                          <SecretGeneratorPopover
                            align="start"
                            triggerSize="xs"
                            triggerLabel="Generate"
                            onApply={(v) => {
                              setDrafts((p) => ({ ...p, [env]: v }))
                              setRevealedEnvs((p) => ({ ...p, [env]: true }))
                            }}
                          />
                          {dirty ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDrafts((p) => ({ ...p, [env]: cell?.value ?? '' }))}
                            >
                              Reset
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            )
          })}

          <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
            <div className="flex items-center gap-2">
              <Label className="text-xs">Duplicate to</Label>
              <Select
                value={duplicateTo}
                onValueChange={(v) => {
                  if (!v) return
                  setDuplicateTo(v)
                  const source = environments.find((e) => row.cells[e]?.exists)
                  if (source) {
                    onStageValue(v, row.key, row.cells[source]?.effectiveValue ?? '')
                    toast.success(`Staged ${row.key} in ${v} from ${source}`)
                  }
                }}
              >
                <SelectTrigger className="w-40">
                  <SelectValue>{duplicateTo || 'Choose env'}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {environments.map((env) => (
                    <SelectItem key={env} value={env} disabled={!capabilitiesByEnv[env]?.canWrite}>
                      {env}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <span className="ml-auto">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmDelete(true)}
                className="-mr-2.5 text-danger hover:bg-danger/10 hover:text-danger"
              >
                <Trash2 /> Delete key
              </Button>
            </span>
          </div>
        </div>
      </div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {row.key}?</AlertDialogTitle>
            <AlertDialogDescription>
              Stages deletion of this key in every writable environment. Nothing is written until
              you commit from the staged-changes dock.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                onDeleteKey(row)
                setConfirmDelete(false)
                onClose()
              }}
            >
              Stage deletion
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
