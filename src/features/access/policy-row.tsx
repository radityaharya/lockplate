import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { RowActions, Td, Tr } from '@/components/layout/page'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueryKeys } from '@/lib/openbao/queries'
import { errorMessage, isDenied } from './access-primitives'

export function PolicyRowFragment({
  name,
  expanded,
  rules,
  protectedPolicy,
  canEdit,
  canDelete,
  detailPolicy,
  detailPending,
  detailError,
  capsLoaded,
  onToggle,
  onDelete,
}: {
  name: string
  expanded: boolean
  rules: number | null | undefined
  protectedPolicy: boolean
  canEdit: boolean
  canDelete: boolean
  detailPolicy?: string
  detailPending: boolean
  detailError: unknown
  capsLoaded: boolean
  onToggle: () => void
  onDelete: () => void
}) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  function startEdit() {
    setDraft(detailPolicy ?? '')
    setSaveError(null)
    setEditing(true)
  }

  async function save() {
    if (!draft.trim()) {
      setSaveError('HCL policy body is required')
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await client.writePolicy(name, draft)
      toast.success(`Saved policy ${name}`)
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policies() })
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policy(name) })
      setEditing(false)
    } catch (err) {
      setSaveError(errorMessage(err, 'Failed to save policy'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Tr interactive onClick={onToggle}>
        <Td>
          <span className="flex min-w-0 items-center gap-1.5">
            {expanded ? (
              <ChevronDown className="size-4 shrink-0 text-fg-subtle" />
            ) : (
              <ChevronRight className="size-4 shrink-0 text-fg-subtle" />
            )}
            <span className="truncate font-mono">{name}</span>
            {protectedPolicy ? <Badge variant="secondary">built-in</Badge> : null}
          </span>
        </Td>
        <Td>
          {name === 'root' ? (
            <span className="text-fg-muted">all paths</span>
          ) : rules === null || rules === undefined ? (
            <span className="text-fg-subtle">—</span>
          ) : (
            <span className="whitespace-nowrap">
              <span className="font-mono tabular-nums">{rules}</span>{' '}
              <span className="text-fg-muted">{rules === 1 ? 'path' : 'paths'}</span>
            </span>
          )}
        </Td>
        <Td>
          <RowActions>
            {canEdit && name !== 'root' && detailPolicy !== undefined ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Edit ${name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onToggle()
                  window.setTimeout(startEdit, 0)
                }}
              >
                <Pencil className="size-3.5" />
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete()
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            ) : null}
          </RowActions>
        </Td>
      </Tr>
      {expanded ? (
        <Tr>
          <Td colSpan={3} className="py-3">
            {name === 'root' ? (
              <p className="max-w-2xl text-sm text-fg-muted">
                The root policy is built into OpenBao. It grants unrestricted access and cannot be
                edited or deleted.
              </p>
            ) : editing ? (
              <div className="flex max-w-3xl flex-col gap-2">
                <Textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={12}
                  className="font-mono text-sm"
                  aria-label={`Edit ${name} policy`}
                  autoFocus
                />
                {saveError ? <p className="text-xs text-danger">{saveError}</p> : null}
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void save()} disabled={saving || !draft.trim()}>
                    {saving ? 'Saving…' : 'Save'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : detailPending ? (
              <Skeleton className="h-40 w-full max-w-3xl" />
            ) : detailError ? (
              <p className="text-sm text-danger">
                {isDenied(detailError)
                  ? `This token cannot read sys/policies/acl/${name}.`
                  : errorMessage(detailError, 'Failed to load policy')}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-fg-subtle">sys/policies/acl/{name}</span>
                  <div className="flex gap-2">
                    {canEdit ? (
                      <Button size="sm" variant="secondary" onClick={startEdit}>
                        <Pencil className="size-3.5" />
                        Edit
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger hover:bg-danger/10 hover:text-danger"
                        onClick={onDelete}
                      >
                        <Trash2 className="size-3.5" />
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </div>
                <CodeBlock
                  value={detailPolicy || '# Empty policy'}
                  label={`${name}.hcl`}
                  maxHeightClass="max-h-96"
                />
                {capsLoaded && !canEdit ? (
                  <p className="text-xs text-fg-subtle">
                    This token cannot update this policy, so it is read-only.
                  </p>
                ) : null}
              </div>
            )}
          </Td>
        </Tr>
      ) : null}
    </>
  )
}
