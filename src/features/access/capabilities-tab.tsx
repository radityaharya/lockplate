import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { Check, Copy, ShieldCheck } from 'lucide-react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { EmptyState, RowActions, Section, Table, Td, Th, THead, Tr } from '@/components/layout/page'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { cn, formatFormError } from '@/lib/utils'
import { ScrollableTable, copyText, errorMessage } from './access-primitives'

interface CapabilityCheck {
  path: string
  capabilities: string[]
}

const capabilityPathSchema = z.object({
  path: z
    .string()
    .trim()
    .refine((val) => val.replace(/^\/+/, '').length > 0, 'Enter an OpenBao path'),
})

export function CapabilitiesTab() {
  const client = useOpenBaoClient()
  const [history, setHistory] = useState<CapabilityCheck[]>([])
  const [evalError, setEvalError] = useState<string | null>(null)
  const [evaluating, setEvaluating] = useState(false)
  const [copiedPath, setCopiedPath] = useState<string | null>(null)

  const form = useForm({
    defaultValues: { path: '' },
    validators: { onChange: capabilityPathSchema },
    onSubmit: async ({ value }) => {
      const path = value.path.trim().replace(/^\/+/, '')
      if (!path) return
      setEvaluating(true)
      setEvalError(null)
      try {
        const caps = await client.capabilitiesSelf([path])
        const entry = { path, capabilities: caps[path] ?? ['deny'] }
        setHistory((prev) => [entry, ...prev.filter((item) => item.path !== path)].slice(0, 20))
      } catch (err) {
        setEvalError(errorMessage(err, 'Failed to check capabilities'))
      } finally {
        setEvaluating(false)
      }
    },
  })

  return (
    <div className="flex flex-col gap-8">
      <form
        className="w-full"
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void form.handleSubmit()
        }}
      >
        <form.Field name="path" validators={{ onChange: capabilityPathSchema.shape.path }}>
          {(field) => {
            const err = field.state.meta.errors[0]
            return (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="capability-path">Path</Label>
                <div className="flex gap-2">
                  <Input
                    id="capability-path"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="secret/data/payments-api/development"
                    className="flex-1 font-mono"
                    autoFocus
                  />
                  <form.Subscribe selector={(s) => [s.isSubmitting, s.canSubmit]}>
                    {([isSubmitting, canSubmit]) => (
                      <Button type="submit" disabled={!canSubmit || isSubmitting || evaluating}>
                        {isSubmitting || evaluating ? 'Checking…' : 'Check'}
                      </Button>
                    )}
                  </form.Subscribe>
                </div>
                {field.state.meta.isTouched && err ? (
                  <p className="text-xs text-danger">{formatFormError(err)}</p>
                ) : null}
              </div>
            )
          }}
        </form.Field>
        {evalError ? <p className="mt-2 text-sm text-danger">{evalError}</p> : null}
      </form>

      <Section title="Checked this session">
        {history.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck />}
            title="No paths checked yet"
            description="Enter a path above to see what this token can do there."
          />
        ) : (
          <ScrollableTable>
            <Table>
              <THead>
                <Tr>
                  <Th>Path</Th>
                  <Th>Capabilities</Th>
                  <Th className="w-16" aria-label="Row actions" />
                </Tr>
              </THead>
              <tbody>
                {history.map((row) => (
                  <Tr key={row.path}>
                    <Td className="font-mono">{row.path}</Td>
                    <Td>
                      <span className="font-mono text-sm">
                        {row.capabilities.map((cap, i) => (
                          <span key={`${cap}-${i}`}>
                            {i > 0 ? <span className="text-fg-subtle">, </span> : null}
                            <span
                              className={cn(
                                cap === 'deny' && 'font-medium text-danger',
                                cap === 'sudo' && 'text-warning',
                                cap !== 'deny' && cap !== 'sudo' && 'text-fg',
                              )}
                            >
                              {cap}
                            </span>
                          </span>
                        ))}
                      </span>
                    </Td>
                    <Td>
                      <RowActions>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Copy ${row.path}`}
                          onClick={() =>
                            void copyText(row.path, () => {
                              setCopiedPath(row.path)
                              window.setTimeout(() => setCopiedPath(null), 1600)
                            })
                          }
                        >
                          {copiedPath === row.path ? (
                            <Check className="size-3.5 text-success" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                        </Button>
                      </RowActions>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </ScrollableTable>
        )}
      </Section>
    </div>
  )
}
