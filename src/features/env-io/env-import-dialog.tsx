import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { detectAndParseSecrets, diffSecretImport, expandEnvReferences } from '@/lib/env-parser'
import { baoQueries } from '@/lib/openbao/queries'
import { normalizeMountPath } from '@/lib/utils'
import { EnvImportConfirm } from './env-import-confirm'
import { EnvImportFooter } from './env-import-footer'
import { EnvImportDiff, type DiffFilter } from './env-import-diff'
import {
  emptyParsedImport,
  EnvImportInput,
  type ImportMode,
  type ParsedImport,
} from './env-import-input'
import { isProductionEnv, useEnvImportCommit, withIncludedCommented } from './env-import-commit'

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

export function EnvImportDialogBody({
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
  const [revealed, setRevealed] = useState(false)
  const [diffFilter, setDiffFilter] = useState<DiffFilter>('all')
  const [casConflict, setCasConflict] = useState<string | null>(null)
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

  const parsed = useMemo<ParsedImport>(() => {
    if (!debouncedRawInput.trim()) {
      return emptyParsedImport()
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

  const syncParsed = useMemo<ParsedImport>(() => {
    if (!rawInput.trim()) {
      return emptyParsedImport()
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

  const { executeImport, handleRefreshCas, refreshingConflict } = useEnvImportCommit({
    client,
    queryClient,
    cleanMount,
    app,
    targetEnv,
    targetCanWrite,
    targetCanRead,
    targetVersion,
    rawInput,
    mode,
    includedCommented,
    expandRefs,
    currentSecrets,
    excludedKeys,
    setCasConflict,
    setProdConfirmOpen,
    onClose,
  })

  function toggleExcludedKey(key: string, include: boolean) {
    setExcludedKeys((prev) => {
      const next = new Set(prev)
      if (include) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleAllChanges(include: boolean) {
    if (include) {
      setExcludedKeys(new Set())
    } else {
      setExcludedKeys(new Set(mutableDiffItems.map((i) => i.key)))
    }
  }

  function toggleCommented(key: string, include: boolean) {
    setIncludedCommented((prev) => {
      const next = new Set(prev)
      if (include) next.add(key)
      else next.delete(key)
      return next
    })
  }

  function selectAllCommented() {
    setIncludedCommented((prev) =>
      prev.size > 0 ? new Set() : new Set(parsed.result.commented?.map((c) => c.key) ?? []),
    )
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

  function handleRawInputChange(value: string) {
    setRawInput(value)
    setLoadedFileName(null)
    form.setFieldValue('rawInput', value)
  }

  function handleClearInput() {
    setRawInput('')
    setLoadedFileName(null)
    form.setFieldValue('rawInput', '')
  }

  function handleTargetEnvChange(value: string) {
    setTargetEnv(value)
    setCasConflict(null)
    form.setFieldValue('targetEnv', value)
  }

  function handleModeChange(nextMode: ImportMode) {
    setMode(nextMode)
    form.setFieldValue('mode', nextMode)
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
          <EnvImportInput
            environments={environments}
            capabilitiesByEnv={capabilitiesByEnv}
            targetEnv={targetEnv}
            onTargetEnvChange={handleTargetEnvChange}
            mode={mode}
            onModeChange={handleModeChange}
            targetCanWrite={targetCanWrite}
            casConflict={casConflict}
            refreshingConflict={refreshingConflict}
            onRefreshCas={() => void handleRefreshCas()}
            rawInput={rawInput}
            onRawInputChange={handleRawInputChange}
            onClearInput={handleClearInput}
            loadedFileName={loadedFileName}
            showFileRaw={showFileRaw}
            onShowFileRawChange={setShowFileRaw}
            onFileLoaded={(content, fileName) => {
              setRawInput(content)
              setLoadedFileName(fileName)
              setShowFileRaw(false)
              setCasConflict(null)
              form.setFieldValue('rawInput', content)
            }}
            parsed={parsed}
            selectedIncomingCount={selectedIncomingCount}
            includedCommented={includedCommented}
            onToggleCommented={toggleCommented}
            onSelectAllCommented={selectAllCommented}
            expandRefs={expandRefs}
            onExpandRefsChange={setExpandRefs}
            expansion={expansion}
            hasBracedRefs={hasBracedRefs}
            revealed={revealed}
          />

          {/* Live diff preview */}
          <div className="space-y-2">
            <EnvImportDiff
              targetEnv={targetEnv}
              hasInput={Boolean(debouncedRawInput.trim())}
              diffFilter={diffFilter}
              onDiffFilterChange={setDiffFilter}
              diffCounts={diffCounts}
              visibleDiffItems={visibleDiffItems}
              mutableDiffItems={mutableDiffItems}
              excludedKeys={excludedKeys}
              onToggleExcludedKey={toggleExcludedKey}
              onToggleAllChanges={toggleAllChanges}
              revealed={revealed}
              onRevealedChange={setRevealed}
            />
          </div>
        </div>

        <form.Subscribe selector={(s) => [s.isSubmitting]}>
          {([isSubmitting]) => (
            <EnvImportFooter
              isSubmitting={Boolean(isSubmitting)}
              netMutationCount={netMutationCount}
              targetEnv={targetEnv}
              targetCanWrite={targetCanWrite}
              mode={mode}
              selectedIncomingCount={selectedIncomingCount}
              rawInput={rawInput}
              onClose={onClose}
            />
          )}
        </form.Subscribe>
      </form>

      <EnvImportConfirm
        open={prodConfirmOpen}
        onOpenChange={setProdConfirmOpen}
        mode={mode}
        targetEnv={targetEnv}
        cleanMount={cleanMount}
        app={app}
        activeRemovedCount={activeRemovedCount}
        targetVersion={targetVersion}
        isImportingProd={isImportingProd}
        onConfirm={() => {
          setIsImportingProd(true)
          void executeImport().finally(() => setIsImportingProd(false))
        }}
      />
    </>
  )
}
