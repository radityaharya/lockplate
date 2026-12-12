import { useMemo, useRef, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Eye, EyeOff, FileUp, Lock, RefreshCw, X } from 'lucide-react'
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
import { Dot, EnvLabel, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { Button, buttonVariants } from '@/components/ui/button'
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
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import {
  detectAndParseSecrets,
  diffSecretImport,
  expandEnvReferences,
  type EnvParseResult,
  type SecretImportDiffItem,
} from '@/lib/env-parser'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import { cn, normalizeMountPath } from '@/lib/utils'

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
  return '•'.repeat(12)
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
  /** Opt-in expansion of `${VAR}` references against file + existing env values. */
  const [expandRefs, setExpandRefs] = useState(false)
  /** Keys unchecked by the user in the diff preview (skipped from import/removal). */
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(() => new Set())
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

  const baseIncoming = useMemo(
    () => withIncludedCommented(parsed.result, includedCommented),
    [parsed.result, includedCommented],
  )

  const hasBracedRefs = useMemo(
    () => Object.values(baseIncoming).some((val) => /\$\{[A-Za-z_][A-Za-z0-9_]*/.test(val)),
    [baseIncoming],
  )

  const expansion = useMemo(
    () =>
      expandRefs
        ? expandEnvReferences(baseIncoming, currentSecrets)
        : { entries: baseIncoming, expandedKeys: [], unresolved: [] },
    [expandRefs, baseIncoming, currentSecrets],
  )

  const effectiveIncoming = expansion.entries

  const diffItems = useMemo(() => {
    if (!debouncedRawInput.trim()) return []
    return diffSecretImport({
      current: currentSecrets,
      incoming: effectiveIncoming,
      mode,
    })
  }, [debouncedRawInput, currentSecrets, effectiveIncoming, mode])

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

  const mutableDiffItems = useMemo(
    () => diffItems.filter((item) => item.status !== 'unchanged'),
    [diffItems],
  )

  const activeMutationCount = useMemo(
    () => mutableDiffItems.filter((item) => !excludedKeys.has(item.key)).length,
    [mutableDiffItems, excludedKeys],
  )

  const activeRemovedCount = useMemo(
    () =>
      diffItems.filter((item) => item.status === 'removed' && !excludedKeys.has(item.key)).length,
    [diffItems, excludedKeys],
  )

  const syncParsed = useMemo(() => {
    if (!rawInput.trim()) {
      return {
        format: 'dotenv' as const,
        result: { entries: {} as Record<string, string>, warnings: [] },
      }
    }
    return detectAndParseSecrets(rawInput)
  }, [rawInput])

  const syncIncoming = useMemo(() => {
    const base = withIncludedCommented(syncParsed.result, includedCommented)
    return expandRefs ? expandEnvReferences(base, currentSecrets).entries : base
  }, [syncParsed.result, includedCommented, expandRefs, currentSecrets])

  const selectedIncomingCount = useMemo(
    () => Object.keys(syncIncoming).filter((key) => !excludedKeys.has(key)).length,
    [syncIncoming, excludedKeys],
  )
  const netMutationCount = activeMutationCount

  function toggleExcludedKey(key: string, include: boolean) {
    setExcludedKeys((prev) => {
      const next = new Set(prev)
      if (include) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function executeImport() {
    if (!targetEnv || !targetCanWrite) {
      toast.error(`You do not have write permission on "${targetEnv || 'target'}"`)
      return
    }
    const freshParsed = detectAndParseSecrets(rawInput)
    const rawMerged = withIncludedCommented(freshParsed.result, includedCommented)
    const expanded = expandRefs ? expandEnvReferences(rawMerged, currentSecrets).entries : rawMerged
    const incoming: Record<string, string> = {}
    for (const [k, v] of Object.entries(expanded)) {
      if (!excludedKeys.has(k)) incoming[k] = v
    }
    const count = Object.keys(incoming).length
    if (count === 0 && mode === 'merge') {
      toast.error('No selected secret entries found to import')
      return
    }

    const nextReplaceData: Record<string, string> = { ...incoming }
    if (mode === 'replace') {
      for (const [k, v] of Object.entries(currentSecrets)) {
        if (!(k in expanded) && excludedKeys.has(k)) {
          nextReplaceData[k] = v
        }
      }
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
              data: mode === 'merge' ? { ...currentSecrets, ...incoming } : nextReplaceData,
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

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import secrets</DialogTitle>
        <DialogDescription className="text-xs sm:text-sm">
          Into{' '}
          <span className="font-mono break-all text-fg">
            {cleanMount}/{app}/{targetEnv || '<env>'}
          </span>{' '}
          <span className="whitespace-nowrap">
            ·{' '}
            <span className="font-mono text-2xs text-fg-subtle tabular-nums">
              CAS v{targetVersion}
            </span>
          </span>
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
              <Label htmlFor="import-target-env">Target environment</Label>
              <Select
                value={targetEnv}
                onValueChange={(val) => {
                  if (!val) return
                  setTargetEnv(val)
                  setCasConflict(null)
                  form.setFieldValue('targetEnv', val)
                }}
              >
                <SelectTrigger id="import-target-env">
                  <SelectValue placeholder="Choose environment">
                    {targetEnv ? <EnvLabel env={targetEnv} /> : null}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {environments.map((env) => {
                    const writable = capabilitiesByEnv
                      ? Boolean(capabilitiesByEnv[env]?.canWrite)
                      : true
                    return (
                      <SelectItem key={env} value={env} disabled={!writable}>
                        <span className="inline-flex items-center gap-2">
                          <EnvLabel env={env} />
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
              <Label>Import mode</Label>
              <div className="inline-flex h-8 w-full items-center gap-0.5 rounded-md border border-hairline bg-surface p-0.5">
                <button
                  type="button"
                  aria-pressed={mode === 'merge'}
                  onClick={() => {
                    setMode('merge')
                    form.setFieldValue('mode', 'merge')
                  }}
                  className={cn(
                    'inline-flex h-full flex-1 cursor-pointer items-center justify-center rounded-sm px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                    mode === 'merge' ? 'bg-surface-hover text-fg' : 'text-fg-muted hover:text-fg',
                  )}
                >
                  Merge
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'replace'}
                  onClick={() => {
                    setMode('replace')
                    form.setFieldValue('mode', 'replace')
                  }}
                  className={cn(
                    'inline-flex h-full flex-1 cursor-pointer items-center justify-center rounded-sm px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                    mode === 'replace' ? 'bg-surface-hover text-fg' : 'text-fg-muted hover:text-fg',
                  )}
                >
                  Replace all
                </button>
              </div>
            </div>
          </div>

          {!targetCanWrite && targetEnv ? (
            <p className="flex items-center gap-2 text-sm text-danger">
              <Lock className="size-3.5 shrink-0" />
              <span>
                Your token only has read access to{' '}
                <EnvLabel env={targetEnv} className="text-sm text-danger" />. Choose a writable
                environment to import secrets.
              </span>
            </p>
          ) : null}

          {mode === 'replace' ? (
            <p className="flex items-center gap-2 text-sm text-warning">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>
                Replace mode overwrites all keys in{' '}
                <span className="font-mono text-sm">{targetEnv}</span>. Keys absent from this import
                will be removed in the new version.
              </span>
            </p>
          ) : null}

          {casConflict ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-danger">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{casConflict}</span>
              </div>
              <Button
                size="xs"
                variant="secondary"
                disabled={refreshingConflict}
                onClick={() => void handleRefreshCas()}
              >
                <RefreshCw className={cn('size-3', refreshingConflict && 'animate-spin')} />
                Refresh latest
              </Button>
            </div>
          ) : null}

          {/* Drag-and-Drop Zone + Paste Input */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="import-raw-input">Paste .env or JSON, or drop a file</Label>
              <div className="flex items-center gap-3">
                {rawInput.trim() ? (
                  <span className="text-xs text-fg-muted tabular-nums">
                    {parsed.format} · {selectedIncomingCount}{' '}
                    {selectedIncomingCount === 1 ? 'key' : 'keys'}
                  </span>
                ) : null}
                {loadedFileName ? (
                  <span className="inline-flex items-center gap-1 font-mono text-xs text-fg-muted">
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
                      <X className="size-3" />
                    </button>
                  </span>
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
                isDragging
                  ? 'border-hairline-strong bg-surface-hover'
                  : 'border-hairline-strong bg-transparent',
              )}
            >
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
                <span className="flex items-center gap-2">
                  <FileUp className="size-4 text-fg-subtle" />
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
                    size="sm"
                    variant="secondary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Browse file…
                  </Button>
                  {rawInput ? (
                    <Button
                      size="sm"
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
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
                  <span>
                    Loaded <code className="font-mono text-fg">{loadedFileName}</code> (raw contents
                    masked by default). Inspect keys in the diff preview below.
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => setShowFileRaw(true)}>
                    <Eye />
                    Show raw input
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
                  className="min-h-[120px] font-mono text-sm"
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

          {/* Optional ${VAR} reference expansion */}
          {hasBracedRefs ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-surface px-3 py-2 text-xs">
              <label className="flex cursor-pointer items-center gap-2.5 text-fg">
                <Checkbox checked={expandRefs} onCheckedChange={(v) => setExpandRefs(Boolean(v))} />
                <span>
                  Expand <code className="font-mono text-fg">${'{VAR}'}</code> references against
                  imported &amp; existing keys
                </span>
              </label>
              {expandRefs ? (
                <span className="font-mono text-2xs text-fg-muted tabular-nums">
                  {expansion.expandedKeys.length} expanded
                  {expansion.unresolved.length > 0
                    ? ` · ${expansion.unresolved.length} unresolved`
                    : ''}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Live diff preview */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex h-8 max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-hairline bg-surface p-0.5 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_left,transparent,black_1.5rem)]">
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
                    aria-pressed={diffFilter === status}
                    onClick={() => setDiffFilter(status)}
                    className={cn(
                      'inline-flex h-full shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      diffFilter === status
                        ? 'bg-surface-hover text-fg'
                        : 'text-fg-muted hover:text-fg',
                    )}
                  >
                    {label}
                    <span className="font-mono text-2xs text-fg-subtle tabular-nums">
                      {diffCounts[status]}
                    </span>
                  </button>
                ))}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setRevealed((r) => !r)}
                  aria-pressed={revealed}
                >
                  {revealed ? <EyeOff /> : <Eye />}
                  {revealed ? 'Mask' : 'Reveal'}
                </Button>
              </div>
            </div>

            {/* Diff table (stacked rows under sm, like Compare) */}
            <div className="hidden sm:block">
              <div className="max-h-64 overflow-y-auto">
                <TableShell>
                  <Table className="table-fixed">
                    <THead>
                      <tr>
                        <Th className="w-10">
                          {mutableDiffItems.length > 0 ? (
                            <Checkbox
                              checked={
                                mutableDiffItems.length > 0 &&
                                mutableDiffItems.every((i) => !excludedKeys.has(i.key))
                              }
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setExcludedKeys(new Set())
                                } else {
                                  setExcludedKeys(new Set(mutableDiffItems.map((i) => i.key)))
                                }
                              }}
                              aria-label="Toggle all changes"
                            />
                          ) : null}
                        </Th>
                        <Th className="w-[26%]">Key</Th>
                        <Th className="w-32">Status</Th>
                        <Th>
                          <EnvLabel
                            env={targetEnv || 'env'}
                            className="text-xs font-medium text-fg-muted"
                          />
                        </Th>
                        <Th>Incoming</Th>
                      </tr>
                    </THead>
                    <tbody>
                      {!debouncedRawInput.trim() ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-10 text-center text-sm text-fg-muted">
                            Paste or drop secrets above to preview the live diff against{' '}
                            <code className="font-mono text-fg">{targetEnv || 'target'}</code>.
                          </td>
                        </tr>
                      ) : visibleDiffItems.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-10 text-center text-sm text-fg-muted">
                            No keys match these filters.
                          </td>
                        </tr>
                      ) : (
                        visibleDiffItems.map((item) => {
                          const isMutable = item.status !== 'unchanged'
                          const isIncluded = !excludedKeys.has(item.key)
                          return (
                            <Tr
                              key={item.key}
                              className={cn(isMutable && !isIncluded && 'opacity-45')}
                            >
                              <Td>
                                {isMutable ? (
                                  <Checkbox
                                    checked={isIncluded}
                                    onCheckedChange={(checked) =>
                                      toggleExcludedKey(item.key, Boolean(checked))
                                    }
                                    aria-label={`Include ${item.key}`}
                                  />
                                ) : null}
                              </Td>
                              <Td className="truncate font-mono" title={item.key}>
                                {item.key}
                              </Td>
                              <Td>
                                <ImportStatusLabel status={item.status} />
                              </Td>
                              <Td
                                className="truncate font-mono"
                                title={revealed ? item.currentValue : undefined}
                              >
                                <DiffValue value={item.currentValue} revealed={revealed} />
                              </Td>
                              <Td
                                className="truncate font-mono"
                                title={revealed ? item.incomingValue : undefined}
                              >
                                <DiffValue value={item.incomingValue} revealed={revealed} />
                              </Td>
                            </Tr>
                          )
                        })
                      )}
                    </tbody>
                  </Table>
                </TableShell>
              </div>
            </div>

            <div className="space-y-2 sm:hidden">
              {!debouncedRawInput.trim() ? (
                <p className="px-1 py-6 text-sm text-fg-muted">
                  Paste or drop secrets above to preview the live diff against{' '}
                  <code className="font-mono text-fg">{targetEnv || 'target'}</code>.
                </p>
              ) : visibleDiffItems.length === 0 ? (
                <p className="px-1 py-6 text-sm text-fg-muted">No keys match these filters.</p>
              ) : (
                visibleDiffItems.map((item) => {
                  const isMutable = item.status !== 'unchanged'
                  const isIncluded = !excludedKeys.has(item.key)
                  return (
                    <div
                      key={item.key}
                      className={cn(
                        'rounded-lg border border-hairline bg-row px-3 py-3',
                        isMutable && !isIncluded && 'opacity-45',
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        {isMutable ? (
                          <Checkbox
                            checked={isIncluded}
                            onCheckedChange={(checked) =>
                              toggleExcludedKey(item.key, Boolean(checked))
                            }
                            aria-label={`Include ${item.key}`}
                          />
                        ) : null}
                        <span
                          className="min-w-0 flex-1 font-mono text-sm break-all"
                          title={item.key}
                        >
                          {item.key}
                        </span>
                        <ImportStatusLabel status={item.status} />
                      </div>
                      <div className="mt-2.5 grid grid-cols-2 gap-3">
                        <div className="min-w-0">
                          <p className="text-xs text-fg-muted">Current</p>
                          <p
                            className="mt-1 truncate font-mono text-sm"
                            title={revealed ? item.currentValue : undefined}
                          >
                            <DiffValue value={item.currentValue} revealed={revealed} />
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs text-fg-muted">Incoming</p>
                          <p
                            className="mt-1 truncate font-mono text-sm"
                            title={revealed ? item.incomingValue : undefined}
                          >
                            <DiffValue value={item.incomingValue} revealed={revealed} />
                          </p>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="mt-4 flex-wrap justify-between gap-y-2">
          <p className="flex flex-wrap items-center gap-1.5 text-sm text-fg-muted">
            <span className="tabular-nums">
              {netMutationCount} change{netMutationCount === 1 ? '' : 's'} to
            </span>
            {targetEnv ? <EnvLabel env={targetEnv} /> : <span>target</span>}
          </p>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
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
                    (selectedIncomingCount === 0 && mode === 'merge') ||
                    !rawInput.trim()
                  }
                >
                  {isSubmitting
                    ? 'Importing…'
                    : mode === 'merge'
                      ? `Merge ${selectedIncomingCount} key${selectedIncomingCount === 1 ? '' : 's'}`
                      : `Replace with ${selectedIncomingCount} key${selectedIncomingCount === 1 ? '' : 's'}`}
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
            <AlertDialogTitle>
              Confirm production import ({mode === 'replace' ? 'replace all' : 'merge'})
            </AlertDialogTitle>
            <AlertDialogDescription>
              You are about to {mode === 'replace' ? 'replace all secrets' : 'merge imported keys'}{' '}
              in <span className="font-mono text-fg">{targetEnv}</span> for{' '}
              <code className="font-mono text-fg">
                {cleanMount}/{app}
              </code>
              {activeRemovedCount > 0 ? `, removing ${activeRemovedCount} existing key(s)` : ''}.
              Confirm you want to write a new version (CAS v{targetVersion}).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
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
              {isImportingProd ? 'Importing…' : `Confirm import to ${targetEnv}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function DiffValue({ value, revealed }: { value: string | undefined; revealed: boolean }) {
  if (value === undefined) return <span className="text-fg-subtle">—</span>
  if (!revealed) return <span className="text-fg-subtle">{maskValue(value)}</span>
  return <span>{value === '' ? '(empty)' : value}</span>
}

const STATUS_META: Record<SecretImportDiffItem['status'], { label: string; dot: string }> = {
  added: { label: 'Added', dot: 'bg-success' },
  changed: { label: 'Changed', dot: 'bg-warning' },
  removed: { label: 'Removed', dot: 'bg-danger' },
  unchanged: { label: 'Unchanged', dot: 'bg-fg-subtle' },
}

function ImportStatusLabel({ status }: { status: SecretImportDiffItem['status'] }) {
  const meta = STATUS_META[status]
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
      <Dot className={meta.dot} />
      {meta.label}
    </span>
  )
}
