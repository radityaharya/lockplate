import { useEffect, useMemo } from 'react'
import { useForm } from '@tanstack/react-form'
import { KeyRound, Lock, Plus, Sparkles } from 'lucide-react'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { Textarea } from '@/components/ui/textarea'
import { secretValueTypeSchema, type SecretValueType } from '@/lib/openbao/metadata'
import { cn, envToneClass } from '@/lib/utils'
import { isProductionEnv, type EnvCapabilities } from './matrix-builder'

export interface AddSecretDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  environments: readonly string[]
  capabilitiesByEnv: Record<string, EnvCapabilities>
  existingKeys: ReadonlySet<string>
  onStageSecret: (params: {
    key: string
    valuesByEnv: Record<string, string>
    valueType: SecretValueType
  }) => void
}

const VALUE_TYPE_LABELS: Record<SecretValueType, string> = {
  string: 'String (single line)',
  boolean: 'Boolean (true / false)',
  url: 'URL / Connection String',
  json: 'JSON Document',
  multiline: 'Multiline / PEM / Certificate',
}

const addSecretSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1, 'Secret key name is required')
      .max(128, 'Secret key must be 128 characters or fewer')
      .regex(
        /^[A-Za-z_][A-Za-z0-9_.-]*$/,
        'Must start with a letter or underscore and contain only letters, digits, _, -, or .',
      ),
    valueType: secretValueTypeSchema,
    sharedValue: z.string(),
    perEnvMode: z.boolean(),
    perEnvValues: z.record(z.string(), z.string()),
    targetEnvs: z.array(z.string()).min(1, 'Select at least one writable environment'),
  })
  .superRefine((val, ctx) => {
    if (val.valueType === 'json') {
      if (val.perEnvMode) {
        for (const env of val.targetEnvs) {
          const raw = (val.perEnvValues[env] ?? '').trim()
          if (!raw) continue
          try {
            JSON.parse(raw)
          } catch {
            ctx.addIssue({
              code: 'custom',
              path: ['perEnvValues'],
              message: `Invalid JSON syntax in "${env}"`,
            })
          }
        }
      } else if (val.sharedValue.trim()) {
        try {
          JSON.parse(val.sharedValue.trim())
        } catch {
          ctx.addIssue({
            code: 'custom',
            path: ['sharedValue'],
            message: 'Value must be valid JSON',
          })
        }
      }
    }
  })

type AddSecretFormValues = z.infer<typeof addSecretSchema>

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

export function AddSecretDialog({
  open,
  onOpenChange,
  environments,
  capabilitiesByEnv,
  existingKeys,
  onStageSecret,
}: AddSecretDialogProps) {
  const writableEnvs = useMemo(
    () => environments.filter((env) => capabilitiesByEnv[env]?.canWrite),
    [environments, capabilitiesByEnv],
  )

  const defaultSelectedEnvs = useMemo(() => {
    const nonProd = writableEnvs.filter((env) => !isProductionEnv(env))
    if (nonProd.length > 0) return nonProd
    return writableEnvs.slice(0, 1)
  }, [writableEnvs])

  const defaultValues: AddSecretFormValues = useMemo(
    () => ({
      key: '',
      valueType: 'string',
      sharedValue: '',
      perEnvMode: false,
      perEnvValues: {},
      targetEnvs: defaultSelectedEnvs,
    }),
    [defaultSelectedEnvs],
  )

  const form = useForm({
    defaultValues,
    validators: {
      onSubmit: addSecretSchema,
    },
    onSubmit: ({ value }) => {
      const cleanKey = value.key.trim()
      const valuesByEnv: Record<string, string> = {}

      for (const env of value.targetEnvs) {
        if (!capabilitiesByEnv[env]?.canWrite) continue
        const raw = value.perEnvMode
          ? (value.perEnvValues[env] ?? (value.valueType === 'boolean' ? 'false' : ''))
          : value.sharedValue
        valuesByEnv[env] = value.valueType === 'boolean' ? (raw === 'true' ? 'true' : 'false') : raw
      }

      onStageSecret({
        key: cleanKey,
        valuesByEnv,
        valueType: value.valueType,
      })
      onOpenChange(false)
    },
  })

  useEffect(() => {
    if (open) {
      form.reset(defaultValues)
    }
  }, [open, defaultValues, form])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-accent" />
            Add Secret Key
          </DialogTitle>
          <DialogDescription>
            Stage a new key across one or more environments. Edits stay local until you commit.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void form.handleSubmit()
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-[1fr_190px]">
            <form.Field
              name="key"
              validators={{
                onChange: addSecretSchema.shape.key,
              }}
            >
              {(field) => {
                const err = formatErrors(field.state.meta.errors)
                const trimmed = field.state.value.trim()
                const alreadyExists = trimmed.length > 0 && existingKeys.has(trimmed)
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="add-secret-key">Key Name</Label>
                      {alreadyExists ? (
                        <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                          Updates existing key
                        </Badge>
                      ) : null}
                    </div>
                    <Input
                      id="add-secret-key"
                      autoFocus
                      placeholder="DATABASE_URL"
                      className="font-mono text-xs"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    {err ? <p className="text-[11px] text-danger">{err}</p> : null}
                  </div>
                )
              }}
            </form.Field>

            <form.Field name="valueType">
              {(field) => (
                <div className="space-y-1.5">
                  <Label>Value Type</Label>
                  <Select
                    value={field.state.value}
                    onValueChange={(next) => {
                      const parsed = secretValueTypeSchema.safeParse(next)
                      if (!parsed.success) return
                      field.handleChange(parsed.data)
                      if (parsed.data === 'boolean') {
                        form.setFieldValue('sharedValue', 'false')
                      }
                    }}
                  >
                    <SelectTrigger className="text-xs">
                      <SelectValue>{VALUE_TYPE_LABELS[field.state.value]}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(VALUE_TYPE_LABELS) as SecretValueType[]).map((type) => (
                        <SelectItem key={type} value={type} className="text-xs">
                          {VALUE_TYPE_LABELS[type]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </form.Field>
          </div>

          <form.Field name="targetEnvs">
            {(field) => {
              const err = formatErrors(field.state.meta.errors)
              const selectedSet = new Set(field.state.value)
              const allWritableSelected =
                writableEnvs.length > 0 && writableEnvs.every((env) => selectedSet.has(env))

              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Target Environments</Label>
                    {writableEnvs.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          field.handleChange(allWritableSelected ? [] : [...writableEnvs])
                        }
                        className="cursor-pointer text-[11px] font-medium text-accent hover:underline"
                      >
                        {allWritableSelected ? 'Deselect all' : 'Select all writable'}
                      </button>
                    ) : null}
                  </div>

                  {environments.length === 0 ? (
                    <p className="rounded-lg border border-hairline bg-canvas/50 px-3 py-2 text-xs text-fg-muted">
                      Create an environment first before staging secrets.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {environments.map((env) => {
                        const canWrite = Boolean(capabilitiesByEnv[env]?.canWrite)
                        const isChecked = selectedSet.has(env)
                        const tone = envToneClass(env)
                        return (
                          <label
                            key={env}
                            className={cn(
                              'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors select-none',
                              canWrite
                                ? 'cursor-pointer hover:bg-surface-elevated/70'
                                : 'cursor-not-allowed opacity-55',
                              isChecked
                                ? 'border-accent/55 bg-accent/8 text-fg'
                                : 'border-hairline bg-canvas/50 text-fg-muted',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Checkbox
                                checked={isChecked}
                                disabled={!canWrite}
                                onCheckedChange={(checked) => {
                                  if (!canWrite) return
                                  const next = checked
                                    ? [...field.state.value, env]
                                    : field.state.value.filter((item) => item !== env)
                                  field.handleChange(next)
                                }}
                              />
                              <span className={cn('size-1.5 shrink-0 rounded-full', tone.dot)} />
                              <span className="truncate font-medium">{env}</span>
                            </span>
                            {!canWrite ? <Lock className="size-3 shrink-0 text-fg-subtle" /> : null}
                          </label>
                        )
                      })}
                    </div>
                  )}
                  {err ? <p className="text-[11px] text-danger">{err}</p> : null}
                </div>
              )
            }}
          </form.Field>

          <form.Subscribe
            selector={(state) => ({
              valueType: state.values.valueType,
              perEnvMode: state.values.perEnvMode,
              targetEnvs: state.values.targetEnvs,
            })}
          >
            {({ valueType, perEnvMode, targetEnvs }) => (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>{perEnvMode ? 'Values per Environment' : 'Initial Value'}</Label>
                  {targetEnvs.length > 1 ? (
                    <form.Field name="perEnvMode">
                      {(modeField) => (
                        <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-fg-muted select-none">
                          <Switch
                            size="sm"
                            checked={modeField.state.value}
                            onCheckedChange={(checked) => modeField.handleChange(Boolean(checked))}
                          />
                          Customize per env
                        </label>
                      )}
                    </form.Field>
                  ) : null}
                </div>

                {!perEnvMode ? (
                  <form.Field name="sharedValue">
                    {(field) => {
                      const err = formatErrors(field.state.meta.errors)
                      if (valueType === 'boolean') {
                        const isTrue = field.state.value === 'true'
                        return (
                          <div className="flex items-center justify-between rounded-lg border border-hairline bg-canvas/60 px-3 py-2.5">
                            <span className="font-mono text-xs text-fg">
                              {isTrue ? 'true' : 'false'}
                            </span>
                            <Switch
                              checked={isTrue}
                              onCheckedChange={(checked) =>
                                field.handleChange(checked ? 'true' : 'false')
                              }
                            />
                          </div>
                        )
                      }
                      if (valueType === 'json' || valueType === 'multiline') {
                        return (
                          <div className="space-y-1.5">
                            <Textarea
                              rows={4}
                              placeholder={
                                valueType === 'json'
                                  ? '{\n  "timeoutMs": 5000,\n  "retries": 3\n}'
                                  : '-----BEGIN PRIVATE KEY-----\n...'
                              }
                              className="font-mono text-xs"
                              value={field.state.value}
                              onBlur={field.handleBlur}
                              onChange={(e) => field.handleChange(e.target.value)}
                            />
                            {err ? <p className="text-[11px] text-danger">{err}</p> : null}
                          </div>
                        )
                      }
                      return (
                        <div className="space-y-1.5">
                          <Input
                            placeholder={
                              valueType === 'url'
                                ? 'https://api.example.com/v1'
                                : 'Enter secret value…'
                            }
                            className="font-mono text-xs"
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChange={(e) => field.handleChange(e.target.value)}
                          />
                          {err ? <p className="text-[11px] text-danger">{err}</p> : null}
                        </div>
                      )
                    }}
                  </form.Field>
                ) : (
                  <form.Field name="perEnvValues">
                    {(field) => {
                      const err = formatErrors(field.state.meta.errors)
                      return (
                        <div className="max-h-56 space-y-2.5 overflow-y-auto pr-1">
                          {targetEnvs.map((env) => {
                            const tone = envToneClass(env)
                            const envVal = field.state.value[env] ?? ''
                            return (
                              <div
                                key={env}
                                className="space-y-1.5 rounded-lg border border-hairline bg-canvas/50 p-2.5"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className={cn('size-1.5 rounded-full', tone.dot)} />
                                  <span className="text-xs font-medium text-fg">{env}</span>
                                </div>
                                {valueType === 'boolean' ? (
                                  <div className="flex items-center justify-between">
                                    <span className="font-mono text-xs text-fg-muted">
                                      {envVal === 'true' ? 'true' : 'false'}
                                    </span>
                                    <Switch
                                      size="sm"
                                      checked={envVal === 'true'}
                                      onCheckedChange={(checked) =>
                                        field.handleChange({
                                          ...field.state.value,
                                          [env]: checked ? 'true' : 'false',
                                        })
                                      }
                                    />
                                  </div>
                                ) : valueType === 'json' || valueType === 'multiline' ? (
                                  <Textarea
                                    rows={2}
                                    placeholder={`Value for ${env}…`}
                                    className="min-h-[60px] font-mono text-xs"
                                    value={envVal}
                                    onChange={(e) =>
                                      field.handleChange({
                                        ...field.state.value,
                                        [env]: e.target.value,
                                      })
                                    }
                                  />
                                ) : (
                                  <Input
                                    placeholder={`Value for ${env}…`}
                                    className="h-8 font-mono text-xs"
                                    value={envVal}
                                    onChange={(e) =>
                                      field.handleChange({
                                        ...field.state.value,
                                        [env]: e.target.value,
                                      })
                                    }
                                  />
                                )}
                              </div>
                            )
                          })}
                          {err ? <p className="text-[11px] text-danger">{err}</p> : null}
                        </div>
                      )
                    }}
                  </form.Field>
                )}
              </div>
            )}
          </form.Subscribe>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting || writableEnvs.length === 0}>
                  {isSubmitting ? (
                    <Sparkles className="size-3.5 animate-spin" />
                  ) : (
                    <Plus className="size-3.5" />
                  )}
                  Stage Secret
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
