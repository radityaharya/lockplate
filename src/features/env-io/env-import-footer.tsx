import { EnvLabel } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import type { ImportMode } from './env-import-input'

export interface EnvImportFooterProps {
  isSubmitting: boolean
  netMutationCount: number
  targetEnv: string
  targetCanWrite: boolean
  mode: ImportMode
  selectedIncomingCount: number
  rawInput: string
  onClose: () => void
}

export function EnvImportFooter({
  isSubmitting,
  netMutationCount,
  targetEnv,
  targetCanWrite,
  mode,
  selectedIncomingCount,
  rawInput,
  onClose,
}: EnvImportFooterProps) {
  return (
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
      </div>
    </DialogFooter>
  )
}
