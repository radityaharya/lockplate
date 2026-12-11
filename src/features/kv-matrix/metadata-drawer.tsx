import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Database, Info, Loader2, Lock, Plus, Save, Tag, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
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
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import {
  OPENBAO_MAX_METADATA_KEYS,
  OPENBAO_MAX_METADATA_VALUE_BYTES,
  parseCustomMetadata,
  secretValueTypeSchema,
  serializeCustomMetadata,
  type AppUiMetadata,
  type KeyUiMetadata,
  type SecretValueType,
} from '@/lib/openbao/metadata'
import { baoQueryKeys } from '@/lib/openbao/queries'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { cn, envToneClass } from '@/lib/utils'
import { buildEnvSubPath, type EnvCapabilities } from './matrix-builder'

export type MetadataDrawerTarget =
  { mode: 'app' } | { mode: 'key'; key: string; inferredType: SecretValueType }

export interface MetadataDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  app: string
  target: MetadataDrawerTarget | null
  environments: readonly string[]
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  defaultEnv?: string
}

const VALUE_TYPE_OPTIONS: { value: SecretValueType; label: string }[] = [
  { value: 'string', label: 'String (default)' },
  { value: 'boolean', label: 'Boolean (Switch)' },
  { value: 'url', label: 'URL / Endpoint' },
  { value: 'json', label: 'JSON Object / Array' },
  { value: 'multiline', label: 'Multiline / PEM' },
]

function measureUtf8Bytes(input: string): number {
  return new TextEncoder().encode(input).byteLength
}

function resolveInitialMetadata(params: {
  target: MetadataDrawerTarget
  selectedEnv: string
  environments: readonly string[]
  metadataByEnv: Record<string, KvMetadata | null | undefined>
}): {
  appOwner: string
  appDescription: string
  appTags: string[]
  keyDescription: string
  keyTags: string[]
  keyValueType: SecretValueType
} {
  const { target, selectedEnv, environments, metadataByEnv } = params
  const parsed = parseCustomMetadata(metadataByEnv[selectedEnv]?.custom_metadata)

  if (target.mode === 'app') {
    let appMeta: AppUiMetadata = parsed.app
    if (!appMeta.owner && !appMeta.description && appMeta.tags.length === 0) {
      for (const env of environments) {
        const candidate = parseCustomMetadata(metadataByEnv[env]?.custom_metadata).app
        if (candidate.owner || candidate.description || candidate.tags.length > 0) {
          appMeta = candidate
          break
        }
      }
    }
    return {
      appOwner: appMeta.owner,
      appDescription: appMeta.description,
      appTags: appMeta.tags,
      keyDescription: '',
      keyTags: [],
      keyValueType: 'string',
    }
  }

  let keyMeta: KeyUiMetadata | undefined = parsed.keys[target.key]
  if (!keyMeta) {
    for (const env of environments) {
      const candidate = parseCustomMetadata(metadataByEnv[env]?.custom_metadata).keys[target.key]
      if (candidate) {
        keyMeta = candidate
        break
      }
    }
  }

  return {
    appOwner: '',
    appDescription: '',
    appTags: [],
    keyDescription: keyMeta?.description ?? '',
    keyTags: keyMeta?.tags ?? [],
    keyValueType: keyMeta?.valueType ?? target.inferredType,
  }
}

export function MetadataDrawer(props: MetadataDrawerProps) {
  const { open, onOpenChange, target, defaultEnv, environments, capabilitiesByEnv } = props

  const initialEnv = useMemo(() => {
    if (defaultEnv && environments.includes(defaultEnv)) return defaultEnv
    const firstWritable = environments.find((env) => capabilitiesByEnv[env]?.canWriteMeta)
    return firstWritable ?? environments[0] ?? ''
  }, [defaultEnv, environments, capabilitiesByEnv])

  const bodyKey = target
    ? `${target.mode}:${target.mode === 'key' ? target.key : 'app'}:${initialEnv}`
    : 'closed'

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Tag className="size-4 text-accent" />
            {target?.mode === 'key' ? (
              <span className="truncate font-mono">{target.key}</span>
            ) : (
              'Application Metadata'
            )}
          </SheetTitle>
          <SheetDescription>
            Stored natively inside OpenBao KV v2{' '}
            <code className="rounded bg-surface-elevated px-1 py-0.5 text-[11px] text-fg">
              custom_metadata
            </code>{' '}
            — no external database required.
          </SheetDescription>
        </SheetHeader>

        {open && target ? (
          <MetadataDrawerBody key={bodyKey} {...props} target={target} initialEnv={initialEnv} />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

interface MetadataDrawerBodyProps extends Omit<MetadataDrawerProps, 'target'> {
  target: MetadataDrawerTarget
  initialEnv: string
}

function MetadataDrawerBody({
  onOpenChange,
  mount,
  app,
  target,
  environments,
  metadataByEnv,
  capabilitiesByEnv,
  initialEnv,
}: MetadataDrawerBodyProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const writableMetaEnvs = useMemo(
    () => environments.filter((env) => capabilitiesByEnv[env]?.canWriteMeta),
    [environments, capabilitiesByEnv],
  )

  const [selectedEnv, setSelectedEnv] = useState(initialEnv)
  const [syncAllEnvs, setSyncAllEnvs] = useState(true)

  const initialFields = useMemo(
    () =>
      resolveInitialMetadata({
        target,
        selectedEnv: initialEnv,
        environments,
        metadataByEnv,
      }),
    [target, initialEnv, environments, metadataByEnv],
  )

  const [keyDescription, setKeyDescription] = useState(initialFields.keyDescription)
  const [keyTags, setKeyTags] = useState<string[]>(initialFields.keyTags)
  const [keyValueType, setKeyValueType] = useState<SecretValueType>(initialFields.keyValueType)

  const [appOwner, setAppOwner] = useState(initialFields.appOwner)
  const [appDescription, setAppDescription] = useState(initialFields.appDescription)
  const [appTags, setAppTags] = useState<string[]>(initialFields.appTags)

  const [tagDraft, setTagDraft] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const parsedSelected = useMemo(
    () => parseCustomMetadata(metadataByEnv[selectedEnv]?.custom_metadata),
    [metadataByEnv, selectedEnv],
  )

  const handleEnvSwitch = (nextEnv: string) => {
    setSelectedEnv(nextEnv)
    setSaveError(null)
    const nextFields = resolveInitialMetadata({
      target,
      selectedEnv: nextEnv,
      environments,
      metadataByEnv,
    })
    setAppOwner(nextFields.appOwner)
    setAppDescription(nextFields.appDescription)
    setAppTags(nextFields.appTags)
    setKeyDescription(nextFields.keyDescription)
    setKeyTags(nextFields.keyTags)
    setKeyValueType(nextFields.keyValueType)
  }

  const previewSerialization = useMemo(() => {
    const nextApp: AppUiMetadata =
      target.mode === 'app'
        ? { owner: appOwner, description: appDescription, tags: appTags }
        : parsedSelected.app

    const nextKeys: Record<string, KeyUiMetadata> = { ...parsedSelected.keys }
    if (target.mode === 'key') {
      nextKeys[target.key] = {
        description: keyDescription,
        tags: keyTags,
        valueType: keyValueType,
      }
    }

    return serializeCustomMetadata({
      app: nextApp,
      keys: nextKeys,
      unmanaged: parsedSelected.unmanaged,
    })
  }, [
    target,
    appOwner,
    appDescription,
    appTags,
    keyDescription,
    keyTags,
    keyValueType,
    parsedSelected,
  ])

  const activeEntryBytes = useMemo(() => {
    if (target.mode === 'key') {
      const serializedVal = previewSerialization.customMetadata[`ui.m.${target.key}`] ?? ''
      return measureUtf8Bytes(serializedVal)
    }
    const ownerBytes = measureUtf8Bytes(previewSerialization.customMetadata['ui.owner'] ?? '')
    const descBytes = measureUtf8Bytes(previewSerialization.customMetadata['ui.desc'] ?? '')
    const tagsBytes = measureUtf8Bytes(previewSerialization.customMetadata['ui.tags'] ?? '')
    return Math.max(ownerBytes, descBytes, tagsBytes)
  }, [target, previewSerialization])

  const addTag = (raw: string) => {
    const parts = raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    if (parts.length === 0) return

    if (target.mode === 'key') {
      const tooLong = parts.filter((p) => p.length > 32)
      if (tooLong.length > 0) {
        toast.warning('Key tags must be 32 characters or fewer')
      }
      const valid = parts.filter((p) => p.length <= 32)
      if (valid.length > 0) {
        setKeyTags((prev) => [...new Set([...prev, ...valid])].slice(0, 12))
      }
    } else {
      setAppTags((prev) => [...new Set([...prev, ...parts])].slice(0, 16))
    }
    setTagDraft('')
  }

  const removeTag = (tagToRemove: string) => {
    if (target.mode === 'app') {
      setAppTags((prev) => prev.filter((t) => t !== tagToRemove))
    } else {
      setKeyTags((prev) => prev.filter((t) => t !== tagToRemove))
    }
  }

  const canSaveSelected = Boolean(capabilitiesByEnv[selectedEnv]?.canWriteMeta)
  const targetWriteEnvs = useMemo(() => {
    if (syncAllEnvs) return writableMetaEnvs
    return selectedEnv && canSaveSelected ? [selectedEnv] : []
  }, [syncAllEnvs, writableMetaEnvs, selectedEnv, canSaveSelected])

  const isOverBudget =
    previewSerialization.exceedsKeyLimit || previewSerialization.oversizedKeys.length > 0

  const handleSave = async () => {
    if (isSaving || isOverBudget || targetWriteEnvs.length === 0) return

    setIsSaving(true)
    setSaveError(null)

    try {
      const preparedWrites = targetWriteEnvs.map((env) => {
        const currentParsed = parseCustomMetadata(metadataByEnv[env]?.custom_metadata)
        const nextApp: AppUiMetadata =
          target.mode === 'app'
            ? { owner: appOwner, description: appDescription, tags: appTags }
            : currentParsed.app
        const nextKeys: Record<string, KeyUiMetadata> = { ...currentParsed.keys }

        if (target.mode === 'key') {
          nextKeys[target.key] = {
            description: keyDescription,
            tags: keyTags,
            valueType: keyValueType,
          }
        }

        const serialized = serializeCustomMetadata({
          app: nextApp,
          keys: nextKeys,
          unmanaged: currentParsed.unmanaged,
        })

        if (serialized.exceedsKeyLimit) {
          throw new Error(
            `Environment "${env}" would exceed OpenBao's ${OPENBAO_MAX_METADATA_KEYS}-key custom_metadata limit (${serialized.totalKeys}/${OPENBAO_MAX_METADATA_KEYS}).`,
          )
        }
        if (serialized.oversizedKeys.length > 0) {
          throw new Error(
            `Metadata value in "${env}" exceeds OpenBao's ${OPENBAO_MAX_METADATA_VALUE_BYTES}-byte limit (${serialized.oversizedKeys.join(', ')}).`,
          )
        }

        return {
          env,
          subPath: buildEnvSubPath(app, env),
          customMetadata: serialized.customMetadata,
        }
      })

      for (const item of preparedWrites) {
        await client.updateKvMetadata({
          mount,
          path: item.subPath,
          customMetadata: item.customMetadata,
        })

        await queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(mount, item.subPath),
        })
      }

      toast.success(
        target.mode === 'app'
          ? `Updated app metadata across ${targetWriteEnvs.length} ${targetWriteEnvs.length === 1 ? 'environment' : 'environments'}`
          : `Saved metadata for ${target.key}`,
      )
      onOpenChange(false)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save metadata'
      setSaveError(msg)
      toast.error(msg)
    } finally {
      setIsSaving(false)
    }
  }

  const totalKeys = previewSerialization.totalKeys
  const keyRatio = Math.min(100, Math.round((totalKeys / OPENBAO_MAX_METADATA_KEYS) * 100))
  const byteRatio = Math.min(
    100,
    Math.round((activeEntryBytes / OPENBAO_MAX_METADATA_VALUE_BYTES) * 100),
  )
  const activeTags = target.mode === 'app' ? appTags : keyTags
  const unmanagedEntries = Object.entries(parsedSelected.unmanaged)

  return (
    <SheetBody className="flex flex-col gap-5">
      {environments.length > 0 ? (
        <div className="space-y-3 rounded-xl border border-hairline bg-canvas/55 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <Label>Metadata Scope</Label>
            {writableMetaEnvs.length > 1 ? (
              <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-fg-muted select-none">
                <Switch
                  size="sm"
                  checked={syncAllEnvs}
                  onCheckedChange={(checked) => setSyncAllEnvs(Boolean(checked))}
                />
                Sync across all writable envs ({writableMetaEnvs.length})
              </label>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Select
              value={selectedEnv}
              onValueChange={(next) => {
                if (typeof next === 'string') handleEnvSwitch(next)
              }}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue>
                  {selectedEnv ? (
                    <span className="flex items-center gap-2">
                      <span
                        className={cn('size-1.5 rounded-full', envToneClass(selectedEnv).dot)}
                      />
                      <span>{selectedEnv}</span>
                    </span>
                  ) : (
                    'Select environment'
                  )}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {environments.map((env) => {
                  const canMeta = Boolean(capabilitiesByEnv[env]?.canWriteMeta)
                  const tone = envToneClass(env)
                  return (
                    <SelectItem key={env} value={env} className="text-xs">
                      <span className="flex items-center gap-2">
                        <span className={cn('size-1.5 rounded-full', tone.dot)} />
                        <span>{env}</span>
                        {!canMeta ? (
                          <span className="text-[10px] text-fg-subtle">(read-only)</span>
                        ) : null}
                      </span>
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>

          {targetWriteEnvs.length === 0 ? (
            <div className="flex items-center gap-1.5 text-[11px] text-warning">
              <Lock className="size-3.5 shrink-0" />
              <span>Your token lacks write permission on KV metadata paths.</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {target.mode === 'app' ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="meta-app-owner">Owner / Team</Label>
            <Input
              id="meta-app-owner"
              placeholder="e.g. platform-security@acme.dev"
              value={appOwner}
              onChange={(e) => setAppOwner(e.target.value)}
              disabled={targetWriteEnvs.length === 0}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="meta-app-desc">Description</Label>
            <Textarea
              id="meta-app-desc"
              rows={3}
              placeholder="Purpose, service ownership, rotation notes…"
              value={appDescription}
              onChange={(e) => setAppDescription(e.target.value)}
              disabled={targetWriteEnvs.length === 0}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Value Presentation Type</Label>
            <Select
              value={keyValueType}
              onValueChange={(next) => {
                const parsed = secretValueTypeSchema.safeParse(next)
                if (parsed.success) setKeyValueType(parsed.data)
              }}
              disabled={targetWriteEnvs.length === 0}
            >
              <SelectTrigger className="text-xs">
                <SelectValue>
                  {VALUE_TYPE_OPTIONS.find((o) => o.value === keyValueType)?.label ?? keyValueType}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {VALUE_TYPE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-fg-subtle">
              Controls inline editing (e.g. Boolean Switch or JSON/Multiline editor).
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="meta-key-desc">Key Description</Label>
            <Textarea
              id="meta-key-desc"
              rows={3}
              maxLength={320}
              placeholder="What does this secret control? Rotation cadence or owner…"
              value={keyDescription}
              onChange={(e) => setKeyDescription(e.target.value)}
              disabled={targetWriteEnvs.length === 0}
            />
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="meta-tag-input">Tags</Label>
        <div className="flex items-center gap-2">
          <Input
            id="meta-tag-input"
            placeholder="Add tag (Enter or comma)…"
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            disabled={targetWriteEnvs.length === 0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                addTag(tagDraft)
              }
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => addTag(tagDraft)}
            disabled={targetWriteEnvs.length === 0 || !tagDraft.trim()}
          >
            <Plus className="size-3.5" />
            Add
          </Button>
        </div>

        {activeTags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {activeTags.map((tag) => (
              <Badge key={tag} variant="default" className="gap-1 pr-1">
                <span>{tag}</span>
                {targetWriteEnvs.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    aria-label={`Remove tag ${tag}`}
                    className="cursor-pointer rounded p-0.5 hover:bg-accent/20"
                  >
                    <X className="size-2.5" />
                  </button>
                ) : null}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-fg-subtle">No tags assigned yet.</p>
        )}
      </div>

      {/* Live OpenBao 64-key / 512-byte budget indicator */}
      <div className="space-y-3 rounded-xl border border-hairline bg-canvas/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Database className="size-3.5 text-accent" />
            OpenBao Metadata Budget
          </span>
          <span className="font-mono text-[10px] text-fg-subtle">{selectedEnv || 'env'}</span>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-fg-muted">Custom metadata keys</span>
            <span
              className={cn(
                'font-mono font-semibold tabular-nums',
                totalKeys > OPENBAO_MAX_METADATA_KEYS
                  ? 'text-danger'
                  : totalKeys >= 52
                    ? 'text-warning'
                    : 'text-fg',
              )}
            >
              {totalKeys} / {OPENBAO_MAX_METADATA_KEYS} keys
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-elevated">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-200',
                totalKeys > OPENBAO_MAX_METADATA_KEYS
                  ? 'bg-danger'
                  : totalKeys >= 52
                    ? 'bg-warning'
                    : 'bg-accent',
              )}
              style={{ width: `${keyRatio}%` }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-fg-muted">
              {target.mode === 'key' ? 'Entry payload size' : 'Largest app field size'}
            </span>
            <span
              className={cn(
                'font-mono font-semibold tabular-nums',
                activeEntryBytes > OPENBAO_MAX_METADATA_VALUE_BYTES
                  ? 'text-danger'
                  : activeEntryBytes >= 420
                    ? 'text-warning'
                    : 'text-fg',
              )}
            >
              {activeEntryBytes} / {OPENBAO_MAX_METADATA_VALUE_BYTES} bytes
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-elevated">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-200',
                activeEntryBytes > OPENBAO_MAX_METADATA_VALUE_BYTES
                  ? 'bg-danger'
                  : activeEntryBytes >= 420
                    ? 'bg-warning'
                    : 'bg-info',
              )}
              style={{ width: `${byteRatio}%` }}
            />
          </div>
        </div>

        {isOverBudget ? (
          <div className="flex items-start gap-2 rounded-lg border border-danger/35 bg-danger/10 px-2.5 py-2 text-[11px] text-danger">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {previewSerialization.exceedsKeyLimit
                ? `Exceeds OpenBao's ${OPENBAO_MAX_METADATA_KEYS}-key limit. Remove unused key metadata before saving.`
                : `Value exceeds ${OPENBAO_MAX_METADATA_VALUE_BYTES} bytes (${previewSerialization.oversizedKeys.join(', ')}). Shorten the description or tags.`}
            </span>
          </div>
        ) : null}
      </div>

      {target.mode === 'app' && unmanagedEntries.length > 0 ? (
        <div className="space-y-2 rounded-xl border border-hairline bg-canvas/45 p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-fg-muted">
            <Info className="size-3.5 text-fg-subtle" />
            Preserved Unmanaged Custom Metadata ({unmanagedEntries.length})
          </div>
          <div className="max-h-32 space-y-1 overflow-y-auto font-mono text-[11px]">
            {unmanagedEntries.map(([k, v]) => (
              <div
                key={k}
                className="flex items-center justify-between gap-2 rounded bg-surface-elevated/60 px-2 py-1"
              >
                <span className="truncate text-fg-muted">{k}</span>
                <span className="truncate text-fg-subtle">{v}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {saveError ? (
        <div className="flex items-start gap-2 rounded-xl border border-danger/35 bg-danger/10 px-3 py-2.5 text-xs text-danger">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      ) : null}

      <div className="mt-auto flex items-center justify-end gap-2 border-t border-hairline pt-4">
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
          Cancel
        </Button>
        <Button
          variant="default"
          onClick={() => void handleSave()}
          disabled={isSaving || isOverBudget || targetWriteEnvs.length === 0}
        >
          {isSaving ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              Saving…
            </>
          ) : (
            <>
              <Save className="size-3.5" />
              Save Metadata
            </>
          )}
        </Button>
      </div>
    </SheetBody>
  )
}
