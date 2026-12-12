import { useForm } from '@tanstack/react-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { formatFormError } from '@/lib/utils'
import { HCL_TEMPLATE, errorMessage } from './access-primitives'

const policyFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Policy name is required')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dots, underscores, or hyphens'),
  policy: z.string().trim().min(1, 'HCL policy body is required'),
})

export function PolicyCreateForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void
  onCreated: (name: string) => Promise<void>
}) {
  const client = useOpenBaoClient()
  const form = useForm({
    defaultValues: { name: '', policy: HCL_TEMPLATE },
    validators: { onChange: policyFormSchema },
    onSubmit: async ({ value }) => {
      const name = value.name.trim()
      if (name === 'root') {
        toast.error('The root policy cannot be modified')
        return
      }
      try {
        await client.writePolicy(name, value.policy)
        toast.success(`Created policy ${name}`)
        await onCreated(name)
      } catch (err) {
        toast.error(errorMessage(err, 'Failed to create policy'))
      }
    },
  })

  return (
    <form
      className="flex max-w-3xl flex-col gap-3 rounded-lg border border-hairline bg-row p-4"
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
    >
      <form.Field name="name" validators={{ onChange: policyFormSchema.shape.name }}>
        {(field) => {
          const err = field.state.meta.errors[0]
          return (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-policy-name">Name</Label>
              <Input
                id="new-policy-name"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="payments-readonly"
                className="max-w-sm font-mono"
                autoFocus
              />
              {field.state.meta.isTouched && err ? (
                <p className="text-xs text-danger">{formatFormError(err)}</p>
              ) : null}
            </div>
          )
        }}
      </form.Field>
      <form.Field name="policy" validators={{ onChange: policyFormSchema.shape.policy }}>
        {(field) => {
          const err = field.state.meta.errors[0]
          return (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-policy-hcl">HCL</Label>
              <Textarea
                id="new-policy-hcl"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                rows={10}
                className="font-mono text-sm"
              />
              {field.state.meta.isTouched && err ? (
                <p className="text-xs text-danger">{formatFormError(err)}</p>
              ) : null}
            </div>
          )
        }}
      </form.Field>
      <div className="flex gap-2">
        <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
          {([isSubmitting, canSubmit]) => (
            <Button type="submit" disabled={!canSubmit || isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create policy'}
            </Button>
          )}
        </form.Subscribe>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
