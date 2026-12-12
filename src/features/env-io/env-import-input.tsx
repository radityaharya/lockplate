import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, Eye, FileUp, Lock, RefreshCw, X } from 'lucide-react'
import { EnvLabel } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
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
import type { EnvParseResult } from '@/lib/env-parser'
import { cn } from '@/lib/utils'

export type ImportMode = 'merge' | 'replace'

export interface ParsedImport {
  format: 'dotenv' | 'json'
  result: EnvParseResult
}

export function emptyParsedImport(): ParsedImport {
  return {
    format: 'dotenv',
    result: { entries: {}, warnings: [] },
  }
}

export interface ImportExpansion {
  expandedKeys: string[]
  unresolved: unknown[]
}

export function isSupportedImportFile(fileName: string): boolean {
  const lower = fileName.toLowerCase()
  return (
    lower === '.env' ||
    lower.startsWith('.env.') ||
    lower.endsWith('.env') ||
    lower.endsWith('.json') ||
    lower.endsWith('.txt')
  )
}

export interface EnvImportInputProps {
  environments: string[]
  capabilitiesByEnv?: Record<string, { canWrite: boolean; canRead: boolean }>
  targetEnv: string
  onTargetEnvChange: (env: string) => void
  mode: ImportMode
  onModeChange: (mode: ImportMode) => void
  targetCanWrite: boolean
  casConflict: string | null
  refreshingConflict: boolean
  onRefreshCas: () => void
  rawInput: string
  onRawInputChange: (value: string) => void
  onClearInput: () => void
  loadedFileName: string | null
  showFileRaw: boolean
  onShowFileRawChange: (show: boolean) => void
  onFileLoaded: (content: string, fileName: string) => void
  parsed: ParsedImport
  selectedIncomingCount: number
  includedCommented: Set<string>
  onToggleCommented: (key: string, include: boolean) => void
  onSelectAllCommented: () => void
  expandRefs: boolean
  onExpandRefsChange: (expand: boolean) => void
  expansion: ImportExpansion
  hasBracedRefs: boolean
  revealed: boolean
}

export function EnvImportInput({
  environments,
  capabilitiesByEnv,
  targetEnv,
  onTargetEnvChange,
  mode,
  onModeChange,
  targetCanWrite,
  casConflict,
  refreshingConflict,
  onRefreshCas,
  rawInput,
  onRawInputChange,
  onClearInput,
  loadedFileName,
  showFileRaw,
  onShowFileRawChange,
  onFileLoaded,
  parsed,
  selectedIncomingCount,
  includedCommented,
  onToggleCommented,
  onSelectAllCommented,
  expandRefs,
  onExpandRefsChange,
  expansion,
  hasBracedRefs,
  revealed,
}: EnvImportInputProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  async function handleFile(file: File) {
    if (!isSupportedImportFile(file.name)) {
      toast.warning(`Reading "${file.name}" as dotenv/JSON text`)
    }
    try {
      const content = await file.text()
      onFileLoaded(content, file.name)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to read file')
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) void handleFile(file)
    e.target.value = ''
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) void handleFile(file)
  }

  return (
    <>
      {/* Target Env & Mode Controls */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="import-target-env">Target environment</Label>
          <Select
            value={targetEnv}
            onValueChange={(val) => {
              if (!val) return
              onTargetEnvChange(val)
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
              onClick={() => onModeChange('merge')}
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
              onClick={() => onModeChange('replace')}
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
            onClick={onRefreshCas}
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
                  onClick={onClearInput}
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
              <Button size="sm" variant="secondary" onClick={() => fileInputRef.current?.click()}>
                Browse file…
              </Button>
              {rawInput ? (
                <Button size="sm" variant="ghost" onClick={onClearInput}>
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
              <Button size="sm" variant="ghost" onClick={() => onShowFileRawChange(true)}>
                <Eye />
                Show raw input
              </Button>
            </div>
          ) : (
            <Textarea
              id="import-raw-input"
              value={rawInput}
              onChange={(e) => onRawInputChange(e.target.value)}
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
            <Button variant="ghost" size="sm" className="-mr-2.5" onClick={onSelectAllCommented}>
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
                      onCheckedChange={(v) => onToggleCommented(c.key, Boolean(v))}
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
            <Checkbox
              checked={expandRefs}
              onCheckedChange={(v) => onExpandRefsChange(Boolean(v))}
            />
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
    </>
  )
}
