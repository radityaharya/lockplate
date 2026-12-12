import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { Plus, Trash2 } from 'lucide-react'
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
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatFormError, normalizeSubPath } from '@/lib/utils'
import { newSecretSchema, nextRowId, type EditableKvRow } from './kv-browser-types'

export type CreateSecretResult = { ok: true } | { ok: false; message: string }

export interface KvCreateSecretDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  path: string
  onCreate: (path: string, rows: EditableKvRow[]) => Promise<CreateSecretResult>
}

interface CreateSecretFormProps {
  mount: string
  path: string
  onCreate: (path: string, rows: EditableKvRow[]) => Promise<CreateSecretResult>
  onDone: () => void
}

function CreateSecretForm({ mount, path, onCreate, onDone }: CreateSecretFormProps) {
  const [newRows, setNewRows] = useState<EditableKvRow[]>([{ id: nextRowId(), key: '', value: '' }])

  const form = useForm({
    defaultValues: {
      path: path ? `${path}/` : '',
    },
    validators: {
      onSubmit: newSecretSchema,
    },
    onSubmit: async ({ value }) => {
      const cleanNewPath = normalizeSubPath(value.path)
      if (!cleanNewPath) {
        toast.error('Secret path is required')
        return
      }
      const nonEmptyRows = newRows.filter((r) => r.key.trim() !== '' || r.value !== '')
      const result = await onCreate(
        cleanNewPath,
        nonEmptyRows.length > 0 ? nonEmptyRows : [{ id: 'init', key: 'KEY', value: '' }],
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      onDone()
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
      className="flex flex-col gap-4"
    >
      <form.Field name="path" validators={{ onChange: newSecretSchema.shape.path }}>
        {(field) => {
          const err = field.state.meta.errors[0]
          return (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="kv-new-secret-path">
                Path <span className="text-fg-subtle">(relative to {mount}/)</span>
              </Label>
              <Input
                id="kv-new-secret-path"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="payments-api/staging"
                className="font-mono"
                autoFocus
              />
              {field.state.meta.isTouched && err ? (
                <p className="text-xs text-danger">{formatFormError(err)}</p>
              ) : null}
            </div>
          )
        }}
      </form.Field>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label>Key-value pairs</Label>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setNewRows((prev) => [...prev, { id: nextRowId(), key: '', value: '' }])}
          >
            <Plus className="size-3" />
            Add row
          </Button>
        </div>
        <div className="flex max-h-52 flex-col gap-2 overflow-y-auto pr-1">
          {newRows.map((row) => (
            <div key={row.id} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
              <Input
                value={row.key}
                onChange={(e) =>
                  setNewRows((prev) =>
                    prev.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)),
                  )
                }
                placeholder="KEY_NAME"
                aria-label="New key name"
                className="h-8 font-mono"
              />
              <Input
                value={row.value}
                onChange={(e) =>
                  setNewRows((prev) =>
                    prev.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)),
                  )
                }
                placeholder="value"
                aria-label="New key value"
                className="h-8 font-mono"
              />
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={newRows.length <= 1}
                aria-label="Remove row"
                onClick={() => setNewRows((prev) => prev.filter((r) => r.id !== row.id))}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </div>

      <DialogFooter>
        <Button variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <form.Subscribe selector={(s) => [s.isSubmitting]}>
          {([isSubmitting]) => (
            <Button type="submit" size="sm" disabled={isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create secret'}
            </Button>
          )}
        </form.Subscribe>
      </DialogFooter>
    </form>
  )
}

export function KvCreateSecretDialog({
  open,
  onOpenChange,
  mount,
  path,
  onCreate,
}: KvCreateSecretDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New secret</DialogTitle>
          <DialogDescription>
            Writes to <span className="font-mono text-fg">{mount}/data/&lt;path&gt;</span> with CAS
            0.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <CreateSecretForm
            mount={mount}
            path={path}
            onCreate={onCreate}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

export interface KvDeleteSecretDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  secretPath: string
  pending: boolean
  onDelete: () => void
}

export function KvDeleteSecretDialog({
  open,
  onOpenChange,
  mount,
  secretPath,
  pending,
  onDelete,
}: KvDeleteSecretDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete secret?</AlertDialogTitle>
          <AlertDialogDescription>
            Deletes{' '}
            <span className="font-mono text-fg">
              {mount}/metadata/{secretPath}
            </span>{' '}
            and every version of this secret. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-sm text-fg outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent/40">
            Cancel
          </AlertDialogClose>
          <Button size="sm" variant="destructive" disabled={pending} onClick={onDelete}>
            {pending ? 'Deleting…' : 'Delete secret'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export interface KvDestroyVersionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  secretPath: string
  version: number | null
  pending: boolean
  onDestroy: () => void
}

export function KvDestroyVersionDialog({
  open,
  onOpenChange,
  mount,
  secretPath,
  version,
  pending,
  onDestroy,
}: KvDestroyVersionDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Destroy v{version ?? ''}?</AlertDialogTitle>
          <AlertDialogDescription>
            Permanently erases version <span className="font-mono text-fg">v{version ?? ''}</span>{' '}
            of{' '}
            <span className="font-mono text-fg">
              {mount}/{secretPath}
            </span>
            . Destroyed versions can never be read or restored.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-hairline px-3 text-sm text-fg outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent/40">
            Cancel
          </AlertDialogClose>
          <Button
            size="sm"
            variant="destructive"
            disabled={pending || version === null}
            onClick={onDestroy}
          >
            {pending ? 'Destroying…' : 'Destroy version'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
