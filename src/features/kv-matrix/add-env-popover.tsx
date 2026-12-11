import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
import { cn } from '@/lib/utils'
import { buildEnvSubPath } from './matrix-builder'

export interface AddEnvPopoverProps {
  mount: string
  app: string
  existingEnvironments: readonly string[]
  secretsByEnv: Record<string, Record<string, string>>
  onCreated?: (env: string) => void
  onClose?: () => void
}

const CLONE_NONE = '__none__'
const PRESETS = ['development', 'staging', 'production', 'qa', 'preview'] as const

export function AddEnvPopover({
  mount,
  app,
  existingEnvironments,
  secretsByEnv,
  onCreated,
  onClose,
}: AddEnvPopoverProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [cloneFrom, setCloneFrom] = useState(CLONE_NONE)
  const [copyValues, setCopyValues] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const presets = PRESETS.filter((p) => !existingEnvironments.some((e) => e.toLowerCase() === p))

  const submit = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Enter an environment name.')
      return
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(trimmed)) {
      setError('Use letters, numbers, ., _ or -, starting with a letter or number.')
      return
    }
    if (existingEnvironments.some((e) => e.toLowerCase() === trimmed.toLowerCase())) {
      setError('This environment already exists.')
      return
    }
    setSaving(true)
    setError(null)
    const initialData: Record<string, string> = {}
    if (cloneFrom !== CLONE_NONE) {
      for (const [k, v] of Object.entries(secretsByEnv[cloneFrom] ?? {})) {
        initialData[k] = copyValues ? v : ''
      }
    }
    const subPath = buildEnvSubPath(app, trimmed)
    try {
      await client.writeKvSecret({ mount, path: subPath, data: initialData, cas: 0 })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) }),
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvSecret(mount, subPath) }),
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) }),
      ])
      toast.success(
        Object.keys(initialData).length > 0
          ? `Created ${trimmed} with ${Object.keys(initialData).length} keys`
          : `Created ${trimmed}`,
      )
      onCreated?.(trimmed)
      onClose?.()
    } catch (err) {
      setError(
        err instanceof OpenBaoError && err.isCasConflict
          ? `"${trimmed}" already exists in OpenBao.`
          : err instanceof Error
            ? err.message
            : 'Failed to create environment',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="w-[min(92vw,340px)] space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="add-env-name">Environment name</Label>
        <Input
          id="add-env-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit()
          }}
          placeholder="staging"
          className="font-mono"
        />
        {presets.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setName(preset)}
                className="cursor-pointer rounded border border-hairline bg-surface px-1.5 py-0.5 text-2xs text-fg-muted transition-colors hover:text-fg"
              >
                {preset}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {existingEnvironments.length > 0 ? (
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <Label>Copy keys from</Label>
            <Select
              value={cloneFrom}
              onValueChange={(v) => {
                if (v) setCloneFrom(v)
              }}
            >
              <SelectTrigger>
                <SelectValue>
                  {cloneFrom === CLONE_NONE
                    ? 'None — start empty'
                    : `${cloneFrom} (${Object.keys(secretsByEnv[cloneFrom] ?? {}).length} keys)`}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={CLONE_NONE}>None — start empty</SelectItem>
                {existingEnvironments.map((env) => (
                  <SelectItem key={env} value={env}>
                    {env} ({Object.keys(secretsByEnv[env] ?? {}).length} keys)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {cloneFrom !== CLONE_NONE ? (
            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm select-none">
              <span>
                Copy values
                <span className="block text-xs text-fg-subtle">
                  Off copies key names with empty values.
                </span>
              </span>
              <Switch size="sm" checked={copyValues} onCheckedChange={setCopyValues} />
            </label>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="text-xs text-danger">{error}</p> : null}

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          size="sm"
          onClick={() => void submit()}
          disabled={saving}
          className={cn(saving && 'opacity-60')}
        >
          {saving ? 'Creating…' : 'Add environment'}
        </Button>
      </div>
    </div>
  )
}
