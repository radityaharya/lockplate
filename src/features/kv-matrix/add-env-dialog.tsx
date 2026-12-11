import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Copy, FolderPlus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueryKeys } from '@/lib/openbao/queries'
import { cn, envToneClass } from '@/lib/utils'
import { buildEnvSubPath } from './matrix-builder'

export interface AddEnvDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  app: string
  existingEnvironments: readonly string[]
  secretsByEnv: Record<string, Record<string, string>>
  onCreated?: (env: string) => void
}

const ENV_PRESETS = ['development', 'staging', 'production', 'qa', 'preview'] as const
const CLONE_NONE = '__none__'

function formatErrors(errors: readonly unknown[]): string | null {
  for (const err of errors) {
    if (!err) continue
    if (typeof err === 'string') return err
    if (typeof err === 'object' && 'message' in err) {
      const msg = (err as { message?: unknown }).message
      if (typeof msg === 'string') return msg
    }
  }
  return null
}

export function AddEnvDialog(props: AddEnvDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderPlus className="size-4 text-accent" />
            New Environment
          </DialogTitle>
          <DialogDescription>
            Creates{' '}
            <span className="font-mono text-fg">
              {props.mount}/data/{props.app}/&lt;env&gt;
            </span>{' '}
            with <span className="font-mono">cas: 0</span> to prevent overwriting an existing
            secret.
          </DialogDescription>
        </DialogHeader>

        {props.open ? <AddEnvForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function AddEnvForm({
  onOpenChange,
  mount,
  app,
  existingEnvironments,
  secretsByEnv,
  onCreated,
}: AddEnvDialogProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [submitError, setSubmitError] = useState<string | null>(null)

  const existingLowerSet = useMemo(
    () => new Set(existingEnvironments.map((e) => e.toLowerCase())),
    [existingEnvironments],
  )

  const schema = useMemo(
    () =>
      z.object({
        name: z
          .string()
          .trim()
          .min(1, 'Environment name is required')
          .max(64, 'Environment name must be 64 characters or fewer')
          .regex(
            /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
            'Start with a letter or number; use letters, numbers, ., _, or -',
          )
          .refine(
            (val) => !existingLowerSet.has(val.toLowerCase()),
            'This environment already exists in this application',
          ),
        cloneFromEnv: z.string(),
        copyValues: z.boolean(),
      }),
    [existingLowerSet],
  )

  const availablePresets = useMemo(
    () => ENV_PRESETS.filter((preset) => !existingLowerSet.has(preset)),
    [existingLowerSet],
  )

  const form = useForm({
    defaultValues: {
      name: '',
      cloneFromEnv: CLONE_NONE,
      copyValues: true,
    },
    validators: {
      onSubmit: schema,
    },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      const envName = value.name.trim()
      const subPath = buildEnvSubPath(app, envName)

      const initialData: Record<string, string> = {}
      if (value.cloneFromEnv !== CLONE_NONE) {
        const sourceSecrets = secretsByEnv[value.cloneFromEnv] ?? {}
        for (const [k, v] of Object.entries(sourceSecrets)) {
          initialData[k] = value.copyValues ? v : ''
        }
      }

      try {
        await client.writeKvSecret({
          mount,
          path: subPath,
          data: initialData,
          cas: 0,
        })

        await Promise.all([
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) }),
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvSecret(mount, subPath) }),
          queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) }),
        ])

        const clonedCount = Object.keys(initialData).length
        toast.success(
          clonedCount > 0
            ? `Created "${envName}" with ${clonedCount} cloned ${clonedCount === 1 ? 'key' : 'keys'}`
            : `Created environment "${envName}"`,
        )
        onCreated?.(envName)
        onOpenChange(false)
      } catch (err) {
        if (err instanceof OpenBaoError && err.isCasConflict) {
          setSubmitError(
            `Environment "${envName}" already exists in OpenBao (CAS=0 check failed). Refresh to view it.`,
          )
          return
        }
        setSubmitError(err instanceof Error ? err.message : 'Failed to create environment')
      }
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
      className="space-y-4"
    >
      <form.Field
        name="name"
        validators={{
          onChange: schema.shape.name,
        }}
      >
        {(field) => {
          const err = formatErrors(field.state.meta.errors)
          return (
            <div className="space-y-2">
              <Label htmlFor="add-env-name">Environment Name</Label>
              <Input
                id="add-env-name"
                autoFocus
                placeholder="e.g. staging"
                className="font-mono text-xs"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
              />
              {availablePresets.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-fg-subtle">Quick presets:</span>
                  {availablePresets.map((preset) => {
                    const tone = envToneClass(preset)
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => field.handleChange(preset)}
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-90',
                          tone.badge,
                        )}
                      >
                        <span className={cn('size-1.5 rounded-full', tone.dot)} />
                        {preset}
                      </button>
                    )
                  })}
                </div>
              ) : null}
              {err ? <p className="text-[11px] text-danger">{err}</p> : null}
            </div>
          )
        }}
      </form.Field>

      {existingEnvironments.length > 0 ? (
        <div className="space-y-3 rounded-xl border border-hairline bg-canvas/50 p-3.5">
          <form.Field name="cloneFromEnv">
            {(field) => {
              const selectedEnv = field.state.value
              const selectedCount =
                selectedEnv !== CLONE_NONE ? Object.keys(secretsByEnv[selectedEnv] ?? {}).length : 0

              return (
                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    <Copy className="size-3.5 text-fg-subtle" />
                    Clone Keys From (optional)
                  </Label>
                  <Select
                    value={selectedEnv}
                    onValueChange={(next) => {
                      if (typeof next === 'string') {
                        field.handleChange(next)
                      }
                    }}
                  >
                    <SelectTrigger className="text-xs">
                      <SelectValue>
                        {selectedEnv === CLONE_NONE
                          ? 'None — start empty'
                          : `${selectedEnv} (${selectedCount} ${selectedCount === 1 ? 'key' : 'keys'})`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={CLONE_NONE} className="text-xs">
                        None — start empty
                      </SelectItem>
                      {existingEnvironments.map((env) => {
                        const count = Object.keys(secretsByEnv[env] ?? {}).length
                        return (
                          <SelectItem key={env} value={env} className="text-xs">
                            {env} ({count} {count === 1 ? 'key' : 'keys'})
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                </div>
              )
            }}
          </form.Field>

          <form.Subscribe selector={(state) => state.values.cloneFromEnv}>
            {(cloneFromEnv) =>
              cloneFromEnv !== CLONE_NONE ? (
                <form.Field name="copyValues">
                  {(copyField) => (
                    <label className="flex cursor-pointer items-center justify-between gap-3 pt-1 text-xs select-none">
                      <div>
                        <p className="font-medium text-fg">Copy secret values</p>
                        <p className="text-[11px] text-fg-subtle">
                          Turn off to copy only key names with empty placeholder values.
                        </p>
                      </div>
                      <Switch
                        size="sm"
                        checked={copyField.state.value}
                        onCheckedChange={(checked) => copyField.handleChange(Boolean(checked))}
                      />
                    </label>
                  )}
                </form.Field>
              ) : null
            }
          </form.Subscribe>
        </div>
      ) : null}

      {submitError ? (
        <div className="flex items-start gap-2 rounded-xl border border-danger/35 bg-danger/10 px-3 py-2.5 text-xs text-danger">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      ) : null}

      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Creating…
                </>
              ) : (
                <>
                  <FolderPlus className="size-3.5" />
                  Create Environment
                </>
              )}
            </Button>
          )}
        </form.Subscribe>
      </DialogFooter>
    </form>
  )
}
