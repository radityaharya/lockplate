import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import type { ImportMode } from './env-import-input'

export interface EnvImportConfirmProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: ImportMode
  targetEnv: string
  cleanMount: string
  app: string
  activeRemovedCount: number
  targetVersion: number
  isImportingProd: boolean
  onConfirm: () => void
}

export function EnvImportConfirm({
  open,
  onOpenChange,
  mode,
  targetEnv,
  cleanMount,
  app,
  activeRemovedCount,
  targetVersion,
  isImportingProd,
  onConfirm,
}: EnvImportConfirmProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Confirm production import ({mode === 'replace' ? 'replace all' : 'merge'})
          </AlertDialogTitle>
          <AlertDialogDescription>
            You are about to {mode === 'replace' ? 'replace all secrets' : 'merge imported keys'} in{' '}
            <span className="font-mono text-fg">{targetEnv}</span> for{' '}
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
          <Button size="sm" variant="destructive" disabled={isImportingProd} onClick={onConfirm}>
            {isImportingProd ? 'Importing…' : `Confirm import to ${targetEnv}`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
