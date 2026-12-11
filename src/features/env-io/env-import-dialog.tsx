import { useMemo, useRef, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Eye,
  EyeOff,
  FileCode2,
  FileJson,
  FileUp,
  Lock,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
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
import { Checkbox } from '@/components/ui/checkbox'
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
import {
  detectAndParseSecrets,
  diffSecretImport,
  type EnvParseResult,
  type SecretImportDiffItem,
} from '@/lib/env-parser'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import { cn, envToneClass, normalizeMountPath } from '@/lib/utils'

export interface EnvImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  app: string
  environments: string[]
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  capabilitiesByEnv?: Record<string, { canWrite: boolean; canRead: boolean }>
  defaultEnv?: string
}

function isProductionEnv(env: string): boolean {
  const lower = env.trim().toLowerCase()
  return lower === 'production' || lower === 'prod'
}

type ImportMode = 'merge' | 'replace'
type DiffFilter = 'all' | SecretImportDiffItem['status']

function maskValue(value: string): string {
  if (value.length === 0) return '(empty)'
  return '•'.repeat(Math.min(Math.max(value.length, 6), 24))
}

function isSupportedImportFile(fileName: string): boolean {
  const lower = fileName.toLowerCase()
  return (
    lower === '.env' ||
    lower.startsWith('.env.') ||
    lower.endsWith('.env') ||
    lower.endsWith('.json') ||
    lower.endsWith('.txt')
  )
}

/** Active entries plus any commented-out entries the user opted in to (active keys win). */
function withIncludedCommented(
  result: EnvParseResult,
  included: Set<string>,
): Record<string, string> {
  if (!result.commented || included.size === 0) return result.entries
  const merged = { ...result.entries }
  for (const c of result.commented) {
    if (included.has(c.key) && !(c.key in merged)) merged[c.key] = c.value
  }
  return merged
}

export function EnvImportDialog({
  open,
  onOpenChange,
  mount,
  app,
  environments,
  secretsByEnv,
  versionsByEnv,
  capabilitiesByEnv,
  defaultEnv,
}: EnvImportDialogProps) {
  const cleanMount = normalizeMountPath(mount)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col overflow-hidden">
        {open ? (
          <EnvImportDialogBody
            key={`${cleanMount}:${app}:${defaultEnv ?? ''}`}
            cleanMount={cleanMount}
            app={app}
            environments={environments}
            secretsByEnv={secretsByEnv}
            versionsByEnv={versionsByEnv}
            capabilitiesByEnv={capabilitiesByEnv}
            defaultEnv={defaultEnv}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

interface EnvImportDialogBodyProps {
  cleanMount: string
  app: string
  environments: string[]
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  capabilitiesByEnv?: Record<string, { canWrite: boolean; canRead: boolean }>
  defaultEnv?: string
  onClose: () => void
}

function EnvImportDialogBody({
  cleanMount,
  app,
  environments,
  secretsByEnv,
  versionsByEnv,
  capabilitiesByEnv,
  defaultEnv,
  onClose,
}: EnvImportDialogBodyProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const writableDefault = environments.find((env) => capabilitiesByEnv?.[env]?.canWrite)
  const resolvedDefaultEnv =
    defaultEnv && environments.includes(defaultEnv)
      ? defaultEnv
      : (writableDefault ?? environments[0] ?? '')

  const [targetEnv, setTargetEnv] = useState(resolvedDefaultEnv)
  const [mode, setMode] = useState<ImportMode>('merge')
  const [rawInput, setRawInput] = useState('')
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null)
  const [showFileRaw, setShowFileRaw] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const [diffFilter, setDiffFilter] = useState<DiffFilter>('all')
  const [casConflict, setCasConflict] = useState<string | null>(null)
  const [refreshingConflict, setRefreshingConflict] = useState(false)
  const [prodConfirmOpen, setProdConfirmOpen] = useState(false)
  /** Keys of commented-out assignments (`# KEY=value`) the user chose to import anyway. */
  const [includedCommented, setIncludedCommented] = useState<Set<string>>(() => new Set())
  const [isImportingProd, setIsImportingProd] = useState(false)

  const [debouncedRawInput] = useDebouncedValue(rawInput, { wait: 120 })

  const targetCaps = targetEnv ? capabilitiesByEnv?.[targetEnv] : undefined
  const targetCanWrite = targetCaps ? targetCaps.canWrite : true
  const targetCanRead = targetCaps ? targetCaps.canRead : true
  const targetIsProd = isProductionEnv(targetEnv)

  const liveTargetQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, targetEnv ? `${app}/${targetEnv}` : ''),
    enabled: Boolean(targetEnv && targetCanRead),
  })

  const parsed = useMemo(() => {
    if (!debouncedRawInput.trim()) {
      return {
        format: 'dotenv' as const,
        result: { entries: {} as Record<string, string>, warnings: [] },
      }
    }
    return detectAndParseSecrets(debouncedRawInput)
  }, [debouncedRawInput])

  const currentSecrets = useMemo(() => {
    if (!targetEnv) return {}
    if (liveTargetQuery.data?.data) {
      const next: Record<string, string> = {}
      for (const [k, v] of Object.entries(liveTargetQuery.data.data)) {
        if (v !== null && v !== undefined) {
          next[k] = typeof v === 'string' ? v : JSON.stringify(v)
        }
      }
      return next
    }
    return secretsByEnv[targetEnv] ?? {}
  }, [liveTargetQuery.data, secretsByEnv, targetEnv])

  const targetVersion = targetEnv
    ? (liveTargetQuery.data?.metadata.version ?? versionsByEnv[targetEnv] ?? 0)
    : 0

  const diffItems = useMemo(() => {
    if (!debouncedRawInput.trim()) return []
    return diffSecretImport({
      current: currentSecrets,
      incoming: withIncludedCommented(parsed.result, includedCommented),
      mode,
    })
  }, [debouncedRawInput, currentSecrets, parsed.result, includedCommented, mode])

  const diffCounts = useMemo(() => {
    const counts: Record<DiffFilter, number> = {
      all: diffItems.length,
      added: 0,
      changed: 0,
      removed: 0,
      unchanged: 0,
    }
    for (const item of diffItems) {
      counts[item.status]++
    }
    return counts
  }, [diffItems])

  const visibleDiffItems = useMemo(() => {
    if (diffFilter === 'all') return diffItems
    return diffItems.filter((item) => item.status === diffFilter)
  }, [diffItems, diffFilter])

  const syncParsed = useMemo(() => {
    if (!rawInput.trim()) {
      return {
        format: 'dotenv' as const,
        result: { entries: {} as Record<string, string>, warnings: [] },
      }
    }
    return detectAndParseSecrets(rawInput)
  }, [rawInput])

  const incomingCount = Object.keys(
    withIncludedCommented(syncParsed.result, includedCommented),
  ).length
  const netMutationCount = diffCounts.added + diffCounts.changed + diffCounts.removed

  async function executeImport() {
    if (!targetEnv || !targetCanWrite) {
      toast.error(`You do not have write permission on "${targetEnv || 'target'}"`)
      return
    }
    const freshParsed = detectAndParseSecrets(rawInput)
    const incoming = withIncludedCommented(freshParsed.result, includedCommented)
    const count = Object.keys(incoming).length
    if (count === 0 && mode === 'merge') {
      toast.error('No valid secret entries found to import')
      return
    }

    const targetPath = `${app}/${targetEnv}`
    const expectedCas = targetVersion
    setCasConflict(null)

    try {
      const written =
        mode === 'merge' && expectedCas > 0 && !targetCanRead
          ? await client.patchKvSecret({
              mount: cleanMount,
              path: targetPath,
              data: incoming,
              cas: expectedCas,
            })
          : await client.writeKvSecret({
              mount: cleanMount,
              path: targetPath,
              data: mode === 'merge' ? { ...currentSecrets, ...incoming } : incoming,
              cas: expectedCas,
            })

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, targetPath],
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(cleanMount, targetPath),
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvList(cleanMount, app),
        }),
      ])

      toast.success(
        `Imported ${count} key${count === 1 ? '' : 's'} into ${targetEnv} (${mode}, v${written.version})`,
      )
      setProdConfirmOpen(false)
      onClose()
    } catch (err) {
      setProdConfirmOpen(false)
      if (err instanceof OpenBaoError && err.isCasConflict) {
        setCasConflict(
          `CAS conflict on ${cleanMount}/${targetPath} (expected v${expectedCas}). Refresh latest version before retrying.`,
        )
        toast.error('CAS conflict detected — refresh latest version to retry')
        return
      }
      toast.error(err instanceof Error ? err.message : 'Failed to import secrets')
    }
  }

  const form = useForm({
    defaultValues: {
      targetEnv: resolvedDefaultEnv,
      mode: 'merge' as ImportMode,
      rawInput: '',
    },
    onSubmit: async () => {
      if (!targetEnv || !targetCanWrite) {
        toast.error('Target environment is read-only or not selected')
        return
      }
      if (targetIsProd) {
        setProdConfirmOpen(true)
        return
      }
      await executeImport()
    },
  })

  async function readDroppedFile(file: File) {
    if (!isSupportedImportFile(file.name)) {
      toast.warning(`Reading "${file.name}" as dotenv/JSON text`)
    }
    try {
      const content = await file.text()
      setRawInput(content)
      setLoadedFileName(file.name)
      setShowFileRaw(false)
      setCasConflict(null)
      form.setFieldValue('rawInput', content)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to read file')
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) {
      void readDroppedFile(file)
    }
    e.target.value = ''
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) {
      void readDroppedFile(file)
    }
  }

  async function handleRefreshCas() {
    if (!targetEnv) return
    setRefreshingConflict(true)
    const targetPath = `${app}/${targetEnv}`
    try {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, targetPath],
        }),
        queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(cleanMount, targetPath),
        }),
      ])
      setCasConflict(null)
      toast.success(`Refreshed latest version for ${targetEnv}`)
    } finally {
      setRefreshingConflict(false)
    }
  }

  const targetTone = targetEnv ? envToneClass(targetEnv) : null

  return (
    <>
      <DialogHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-lg border border-accent/35 bg-accent-soft text-accent">
              <Upload className="size-3.5" />
            </div>
            <DialogTitle>Import .env / JSON Secrets</DialogTitle>
          </div>
          {targetEnv ? (
            <Badge variant="secondary" className="font-mono">
              CAS v{targetVersion}
            </Badge>
          ) : null}
        </div>
        <DialogDescription className="font-mono text-2xs">
          {cleanMount}/{app}/{targetEnv || '<env>'} · Drop a file or paste dotenv/JSON to preview
          exact key changes before committing.
        </DialogDescription>
      </DialogHeader>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {/* Target Env & Mode Controls */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="import-target-env">Target Environment</Label>
              <Select
                value={targetEnv}
                onValueChange={(val) => {
                  if (!val) return
                  setTargetEnv(val)
                  setCasConflict(null)
                  form.setFieldValue('targetEnv', val)
                }}
              >
                <SelectTrigger id="import-target-env" className="font-mono text-xs">
                  <SelectValue placeholder="Choose environment" />
                </SelectTrigger>
                <SelectContent>
                  {environments.map((env) => {
                    const tone = envToneClass(env)
                    const writable = capabilitiesByEnv
                      ? Boolean(capabilitiesByEnv[env]?.canWrite)
                      : true
                    return (
                      <SelectItem key={env} value={env} disabled={!writable}>
                        <span className="inline-flex items-center gap-2 font-mono text-xs">
                          <span className={cn('size-2 rounded-full', tone.dot)} />
                          {env}
                          {!writable ? (
                            <span className="text-2xs text-fg-subtle">(read-only)</span>
                          ) : null}
                        </span>
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Import Mode</Label>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-hairline bg-canvas p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('merge')
                    form.setFieldValue('mode', 'merge')
                  }}
                  className={cn(
                    'cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                    mode === 'merge'
                      ? 'bg-surface-elevated text-fg '
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  Merge (Patch)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('replace')
                    form.setFieldValue('mode', 'replace')
                  }}
                  className={cn(
                    'cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                    mode === 'replace'
                      ? 'bg-danger/20 text-danger '
                      : 'text-fg-muted hover:text-fg',
                  )}
                >
                  Replace All
                </button>
              </div>
            </div>
          </div>

          {!targetCanWrite && targetEnv ? (
            <div className="flex items-center gap-2 rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
              <Lock className="size-3.5 shrink-0" />
              <span>
                Your token only has read access to <code className="font-mono">{targetEnv}</code>.
                Choose a writable environment to import secrets.
              </span>
            </div>
          ) : null}

          {mode === 'replace' ? (
            <div className="flex items-center gap-2 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-warning">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>
                Replace mode overwrites all keys in <code className="font-mono">{targetEnv}</code>.
                Keys absent from this import will be removed in the new version.
              </span>
            </div>
          ) : null}

          {casConflict ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{casConflict}</span>
              </div>
              <Button
                size="xs"
                variant="secondary"
                disabled={refreshingConflict}
                onClick={() => void handleRefreshCas()}
              >
                <RefreshCw className={cn('size-3', refreshingConflict && 'animate-spin')} />
                Refresh Latest
              </Button>
            </div>
          ) : null}

          {/* Drag-and-Drop Zone + Paste Input */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="import-raw-input">Paste .env or JSON, or Drop a File</Label>
              <div className="flex items-center gap-1.5">
                {rawInput.trim() ? (
                  <Badge
                    variant={parsed.format === 'json' ? 'info' : 'default'}
                    className="font-mono text-2xs"
                  >
                    {parsed.format === 'json' ? (
                      <FileJson className="size-3" />
                    ) : (
                      <FileCode2 className="size-3" />
                    )}
                    {parsed.format.toUpperCase()} · {incomingCount}{' '}
                    {incomingCount === 1 ? 'key' : 'keys'}
                  </Badge>
                ) : null}
                {loadedFileName ? (
                  <Badge variant="secondary" className="gap-1 font-mono text-2xs">
                    {loadedFileName}
                    <button
                      type="button"
                      onClick={() => {
                        setLoadedFileName(null)
                        setRawInput('')
                        form.setFieldValue('rawInput', '')
                      }}
                      className="cursor-pointer text-fg-subtle hover:text-fg"
                      aria-label="Clear loaded file"
                    >
                      <X className="size-2.5" />
                    </button>
                  </Badge>
                ) : null}
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault()
                e.stopPropagation()
                if (!isDragging) setIsDragging(true)
              }}
              onDragLeave={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setIsDragging(false)
              }}
              onDrop={handleDrop}
              className={cn(
                'rounded-lg border border-dashed p-3 transition-colors',
                isDragging ? 'border-accent bg-accent-soft/30' : 'border-hairline-strong bg-canvas',
              )}
            >
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
                <span className="flex items-center gap-2">
                  <FileUp className="size-4 text-accent" />
                  <span>
                    Drag &amp; drop <code className="font-mono text-fg">.env</code>,{' '}
                    <code className="font-mono text-fg">.env.*</code>, or{' '}
                    <code className="font-mono text-fg">.json</code> here
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".env,.env.*,.json,.txt,text/plain,application/json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Browse File…
                  </Button>
                  {rawInput ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setRawInput('')
                        setLoadedFileName(null)
                        form.setFieldValue('rawInput', '')
                      }}
                    >
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>

              {loadedFileName && !showFileRaw ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface-elevated px-3 py-2.5 text-xs text-fg-muted">
                  <span>
                    Loaded <code className="font-mono text-fg">{loadedFileName}</code> (raw contents
                    masked by default). Inspect keys in the diff preview below.
                  </span>
                  <Button size="xs" variant="ghost" onClick={() => setShowFileRaw(true)}>
                    <Eye className="size-3" />
                    Show Raw Input
                  </Button>
                </div>
              ) : (
                <Textarea
                  id="import-raw-input"
                  value={rawInput}
                  onChange={(e) => {
                    setRawInput(e.target.value)
                    setLoadedFileName(null)
                    form.setFieldValue('rawInput', e.target.value)
                  }}
                  placeholder={`# Paste .env or JSON object\nDATABASE_URL="postgres://user:pass@host:5432/app"\nSTRIPE_API_KEY=sk_live_...\n# or { "API_KEY": "secret" }`}
                  className="min-h-[120px] font-mono text-xs"
                />
              )}
            </div>
          </div>

          {/* Parser notes */}
          {parsed.result.warnings.length > 0 ? (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs font-medium text-fg-muted">
                <AlertTriangle className="size-3.5 text-warning" />
                {parsed.result.warnings.length} line
                {parsed.result.warnings.length === 1 ? '' : 's'} need attention
              </p>
              <ul className="max-h-28 space-y-0.5 overflow-y-auto rounded-md border border-hairline bg-surface px-3 py-2 text-xs">
                {parsed.result.warnings.map((w, idx) => (
                  <li key={`${w.line}-${idx}`} className="flex gap-3">
                    <span className="w-12 shrink-0 font-mono text-fg-subtle tabular-nums">
                      L{w.line}
                    </span>
                    <span className="text-fg-muted">{w.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Commented-out assignments: opt-in */}
          {parsed.result.commented && parsed.result.commented.length > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-fg-muted">
                  {parsed.result.commented.length} commented-out key
                  {parsed.result.commented.length === 1 ? '' : 's'} · not imported unless selected
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="-mr-2.5"
                  onClick={() =>
                    setIncludedCommented((prev) =>
                      prev.size > 0
                        ? new Set()
                        : new Set(parsed.result.commented?.map((c) => c.key) ?? []),
                    )
                  }
                >
                  {includedCommented.size > 0 ? 'Clear' : 'Select all'}
                </Button>
              </div>
              <ul className="max-h-32 divide-y divide-hairline overflow-y-auto rounded-md border border-hairline bg-surface">
                {parsed.result.commented.map((c) => {
                  const shadowed = c.key in parsed.result.entries
                  const checked = includedCommented.has(c.key) && !shadowed
                  return (
                    <li key={`${c.line}-${c.key}`}>
                      <label
                        className={cn(
                          'flex h-9 items-center gap-3 px-3 text-xs',
                          shadowed ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          disabled={shadowed}
                          onCheckedChange={(v) =>
                            setIncludedCommented((prev) => {
                              const next = new Set(prev)
                              if (v) next.add(c.key)
                              else next.delete(c.key)
                              return next
                            })
                          }
                        />
                        <span className="w-12 shrink-0 font-mono text-fg-subtle tabular-nums">
                          L{c.line}
                        </span>
                        <span className="truncate font-mono text-fg">{c.key}</span>
                        <span className="ml-auto truncate font-mono text-fg-subtle">
                          {shadowed
                            ? 'also set uncommented'
                            : revealed
                              ? c.value || '(empty)'
                              : '••••••••••••'}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : null}

          {/* Live Diff Preview Table */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['all', 'All'],
                    ['added', 'Added'],
                    ['changed', 'Changed'],
                    ['removed', 'Removed'],
                    ['unchanged', 'Unchanged'],
                  ] as const
                ).map(([status, label]) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setDiffFilter(status)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-2xs font-medium transition-colors',
                      diffFilter === status
                        ? 'bg-surface-elevated text-fg '
                        : 'text-fg-muted hover:text-fg',
                    )}
                  >
                    <span>{label}</span>
                    <span className="font-mono text-2xs text-fg-subtle tabular-nums">
                      {diffCounts[status]}
                    </span>
                  </button>
                ))}
              </div>

              <label className="flex cursor-pointer items-center gap-1.5 text-2xs text-fg-muted select-none">
                <Switch
                  size="sm"
                  checked={revealed}
                  onCheckedChange={(checked) => setRevealed(Boolean(checked))}
                />
                {revealed ? (
                  <Eye className="size-3.5 text-accent" />
                ) : (
                  <EyeOff className="size-3.5 text-fg-subtle" />
                )}
                <span>Reveal values</span>
              </label>
            </div>

            <div className="overflow-hidden rounded-lg border border-hairline bg-canvas">
              <div className="grid grid-cols-[minmax(140px,1fr)_92px_1fr_1fr] gap-3 border-b border-hairline bg-surface-elevated px-3 py-2 text-2xs font-medium text-fg-muted">
                <div>Key</div>
                <div>Change</div>
                <div>Current ({targetEnv || 'env'})</div>
                <div>Incoming</div>
              </div>

              {!debouncedRawInput.trim() ? (
                <div className="px-4 py-8 text-center text-xs text-fg-subtle">
                  Paste or drop secrets above to preview the live diff against{' '}
                  <code className="font-mono text-fg-muted">{targetEnv || 'target'}</code>.
                </div>
              ) : visibleDiffItems.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-fg-muted">
                  No keys match the active filter.
                </div>
              ) : (
                <div className="max-h-56 divide-y divide-hairline/60 overflow-y-auto">
                  {visibleDiffItems.map((item) => (
                    <div
                      key={item.key}
                      className={cn(
                        'grid grid-cols-[minmax(140px,1fr)_92px_1fr_1fr] items-start gap-3 px-3 py-2 text-xs',
                        item.status === 'added' && 'bg-success/8',
                        item.status === 'changed' && 'bg-warning/8',
                        item.status === 'removed' && 'bg-danger/8',
                      )}
                    >
                      <div className="truncate font-mono font-medium text-fg" title={item.key}>
                        {item.key}
                      </div>
                      <div>
                        <ImportStatusBadge status={item.status} />
                      </div>
                      <div className="min-w-0 font-mono text-2xs break-all whitespace-pre-wrap text-fg-muted">
                        {item.currentValue !== undefined ? (
                          <span
                            className={cn(
                              item.status === 'removed' && 'text-danger line-through',
                              item.status === 'changed' && 'text-warning',
                            )}
                          >
                            {revealed
                              ? item.currentValue || '(empty)'
                              : maskValue(item.currentValue)}
                          </span>
                        ) : (
                          <span className="italic text-fg-subtle">—</span>
                        )}
                      </div>
                      <div className="min-w-0 font-mono text-2xs break-all whitespace-pre-wrap">
                        {item.incomingValue !== undefined ? (
                          <span
                            className={cn(
                              item.status === 'added'
                                ? 'text-success'
                                : item.status === 'changed'
                                  ? 'text-accent'
                                  : 'text-fg-muted',
                            )}
                          >
                            {revealed
                              ? item.incomingValue || '(empty)'
                              : maskValue(item.incomingValue)}
                          </span>
                        ) : (
                          <span className="italic text-danger/80">removed</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="mt-4 justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
            {targetTone ? (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-2xs',
                  targetTone.badge,
                )}
              >
                <span className={cn('size-1.5 rounded-full', targetTone.dot)} />
                {targetEnv}
              </span>
            ) : null}
            <span className="tabular-nums">
              {netMutationCount} change{netMutationCount === 1 ? '' : 's'}
              {diffCounts.removed > 0 ? ` (${diffCounts.removed} removed)` : ''}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <form.Subscribe selector={(s) => [s.isSubmitting]}>
              {([isSubmitting]) => (
                <Button
                  type="submit"
                  size="sm"
                  variant={mode === 'replace' ? 'destructive' : 'default'}
                  disabled={
                    isSubmitting ||
                    !targetEnv ||
                    !targetCanWrite ||
                    (incomingCount === 0 && mode === 'merge') ||
                    !rawInput.trim()
                  }
                >
                  <Upload className="size-3.5" />
                  {isSubmitting
                    ? 'Importing…'
                    : mode === 'merge'
                      ? `Merge ${incomingCount} Key${incomingCount === 1 ? '' : 's'}`
                      : `Replace with ${incomingCount} Key${incomingCount === 1 ? '' : 's'}`}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </DialogFooter>
      </form>

      {/* Production Import Confirmation Guardrail */}
      <AlertDialog open={prodConfirmOpen} onOpenChange={setProdConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-danger">
              <ShieldAlert className="size-4" />
              Confirm Production Import ({mode === 'replace' ? 'Replace All' : 'Merge'})
            </AlertDialogTitle>
            <AlertDialogDescription>
              You are about to {mode === 'replace' ? 'replace all secrets' : 'merge imported keys'}{' '}
              in <strong className="font-mono text-danger">{targetEnv}</strong> for{' '}
              <code className="font-mono text-fg">
                {cleanMount}/{app}
              </code>
              {diffCounts.removed > 0 ? `, removing ${diffCounts.removed} existing key(s)` : ''}.
              Confirm you want to write a new version (CAS v{targetVersion}).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-xs font-medium text-fg hover:bg-surface-elevated">
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={isImportingProd}
              onClick={async () => {
                setIsImportingProd(true)
                try {
                  await executeImport()
                } finally {
                  setIsImportingProd(false)
                }
              }}
            >
              <Upload className="size-3.5" />
              {isImportingProd ? 'Importing…' : `Confirm Import to ${targetEnv}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function ImportStatusBadge({ status }: { status: SecretImportDiffItem['status'] }) {
  switch (status) {
    case 'added':
      return (
        <Badge variant="success" className="text-2xs">
          + Added
        </Badge>
      )
    case 'changed':
      return (
        <Badge variant="warning" className="text-2xs">
          ~ Changed
        </Badge>
      )
    case 'removed':
      return (
        <Badge variant="danger" className="text-2xs">
          − Removed
        </Badge>
      )
    case 'unchanged':
      return (
        <Badge variant="outline" className="text-2xs">
          = Same
        </Badge>
      )
  }
}
