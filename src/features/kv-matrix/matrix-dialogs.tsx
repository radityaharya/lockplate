import type { Dispatch, SetStateAction } from 'react'
import { useBlocker } from '@tanstack/react-router'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { StagedChangesSummary } from './matrix-builder'

export interface MatrixDialogsProps {
  mount: string
  app: string
  deleteAppOpen: boolean
  setDeleteAppOpen: Dispatch<SetStateAction<boolean>>
  onDeleteApplication: () => Promise<void>
  envToDelete: string | null
  setEnvToDelete: (env: string | null) => void
  onDeleteEnvConfirmed: () => Promise<void>
  navBlocker: ReturnType<typeof useBlocker>
  stagedSummary: StagedChangesSummary
  onDiscardStaged: () => void
}

export function MatrixDialogs({
  mount,
  app,
  deleteAppOpen,
  setDeleteAppOpen,
  onDeleteApplication,
  envToDelete,
  setEnvToDelete,
  onDeleteEnvConfirmed,
  navBlocker,
  stagedSummary,
  onDiscardStaged,
}: MatrixDialogsProps) {
  return (
    <>
      <AlertDialog open={deleteAppOpen} onOpenChange={setDeleteAppOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {app}?</AlertDialogTitle>
            <AlertDialogDescription>
              Deletes every environment under {mount}/{app}, including all secret data and versions.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setDeleteAppOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void onDeleteApplication()}>
              Delete application
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={envToDelete !== null} onOpenChange={(o) => !o && setEnvToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {envToDelete}?</AlertDialogTitle>
            <AlertDialogDescription>
              Removes {mount}/{app}/{envToDelete} and all its versions.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setEnvToDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void onDeleteEnvConfirmed()}>
              Delete environment
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={navBlocker.status === 'blocked'}
        onOpenChange={(open) => {
          if (!open && navBlocker.status === 'blocked') {
            navBlocker.reset()
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard uncommitted changes?</AlertDialogTitle>
            <AlertDialogDescription>
              You have {stagedSummary.totalEdits} staged{' '}
              {stagedSummary.totalEdits === 1 ? 'edit' : 'edits'} across {stagedSummary.envCount}{' '}
              {stagedSummary.envCount === 1 ? 'environment' : 'environments'} that have not been
              committed to OpenBao yet.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                if (navBlocker.status === 'blocked') navBlocker.reset()
              }}
            >
              Stay on page
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                onDiscardStaged()
                if (navBlocker.status === 'blocked') navBlocker.proceed()
              }}
            >
              Discard &amp; leave
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
