import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Dot, envDotClass } from '@/components/layout/page'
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
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueryKeys } from '@/lib/openbao/queries'
import { cn } from '@/lib/utils'

/** Suggested out of the box; all selected by default. */
const DEFAULT_ENVS = ['development', 'staging', 'production'] as const

const NAME_RE = /^[a-z0-9][a-z0-9._-]*$/

export interface NewApplicationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** KV v2 mounts the user can pick from. */
  mounts: string[]
  defaultMount?: string
  /** Existing app or bundle names on the selected mount, for the duplicate check. */
  existingApps?: (mount: string) => string[]
  /** `'app'` creates `<mount>/<name>/<env>`; `'shared'` creates `<mount>/shared/<name>/<env>`. */
  kind?: 'app' | 'shared'
}

export function NewApplicationDialog(props: NewApplicationDialogProps) {
  // Remount per open so the form always starts clean.
  return props.open ? <NewApplicationForm {...props} /> : <Dialog open={false} />
}

function NewApplicationForm({
  open,
  onOpenChange,
  mounts,
  defaultMount,
  existingApps,
  kind = 'app',
}: NewApplicationDialogProps) {
  const isShared = kind === 'shared'
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const [mount, setMount] = useState(defaultMount ?? mounts[0] ?? 'secret')
  const [name, setName] = useState('')
  const [envs, setEnvs] = useState<string[]>([...DEFAULT_ENVS])
  const [selected, setSelected] = useState<Set<string>>(() => new Set(DEFAULT_ENVS))
  const [adding, setAdding] = useState(false)
  const [customEnv, setCustomEnv] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const cleanName = name.trim().replace(/^\/+|\/+$/g, '')
  const nameError =
    cleanName.length === 0
      ? null
      : !NAME_RE.test(cleanName)
        ? 'Use lowercase letters, numbers, dots, dashes or underscores.'
        : existingApps?.(mount).includes(cleanName)
          ? `${cleanName} already exists in ${mount}/.`
          : null
  const chosen = envs.filter((e) => selected.has(e))
  const canSubmit = cleanName.length > 0 && !nameError && chosen.length > 0 && !submitting

  function toggle(env: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(env)) next.delete(env)
      else next.add(env)
      return next
    })
  }

  function addCustom() {
    const env = customEnv
      .trim()
      .toLowerCase()
      .replace(/^\/+|\/+$/g, '')
    if (!env || !NAME_RE.test(env)) {
      if (env)
        toast.error(
          'Environment names use lowercase letters, numbers, dots, dashes or underscores.',
        )
      return
    }
    if (!envs.includes(env)) setEnvs((prev) => [...prev, env])
    setSelected((prev) => new Set(prev).add(env))
    setCustomEnv('')
    setAdding(false)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setSubmitting(true)
    const created: string[] = []
    try {
      for (const env of chosen) {
        await client.writeKvSecret({
          mount,
          path: isShared ? `shared/${cleanName}/${env}` : `${cleanName}/${env}`,
          data: isShared ? {} : { APP_ENV: env },
          cas: 0, // never overwrite an existing path
        })
        created.push(env)
      }
      await queryClient.invalidateQueries({
        queryKey: baoQueryKeys.kvList(mount, isShared ? 'shared' : ''),
      })
      toast.success(
        `Created ${isShared ? `shared/${cleanName}` : cleanName} with ${created.length} environment${created.length === 1 ? '' : 's'}`,
      )
      onOpenChange(false)
      if (isShared) {
        void navigate({ to: '/shared/$mount/$bundle', params: { mount, bundle: cleanName } })
      } else {
        void navigate({ to: '/apps/$mount/$app', params: { mount, app: cleanName } })
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unknown error'
      toast.error(
        created.length > 0
          ? `Created ${created.join(', ')}, then failed: ${reason}`
          : `Couldn't create ${cleanName}: ${reason}`,
      )
      if (created.length > 0) {
        await queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvList(mount, isShared ? 'shared' : ''),
        })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isShared ? 'New shared bundle' : 'New application'}</DialogTitle>
          <DialogDescription>
            Creates{' '}
            <span className="font-mono text-fg">
              {mount}/{isShared ? 'shared/' : ''}
              {cleanName || '<name>'}/
            </span>{' '}
            with one path per environment.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {mounts.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-app-mount">Mount</Label>
              <Select
                value={mount}
                onValueChange={(v) => {
                  if (v) setMount(v)
                }}
              >
                <SelectTrigger id="new-app-mount">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {mounts.map((m) => (
                    <SelectItem key={m} value={m}>
                      <span className="font-mono">{m}/</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-app-name">Name</Label>
            <Input
              id="new-app-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isShared ? 'dwh' : 'billing-worker'}
              className="font-mono"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? 'new-app-name-error' : undefined}
            />
            {nameError ? (
              <p id="new-app-name-error" className="text-xs text-danger">
                {nameError}
              </p>
            ) : null}
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-fg-muted">Environments</legend>
            <div className="flex flex-wrap gap-1.5">
              {envs.map((env) => {
                const on = selected.has(env)
                return (
                  <button
                    key={env}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(env)}
                    className={cn(
                      'inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      on
                        ? 'border-hairline-strong bg-surface-hover text-fg'
                        : 'border-dashed border-hairline-strong text-fg-subtle hover:text-fg-muted',
                    )}
                  >
                    <Dot className={on ? envDotClass(env) : 'bg-fg-subtle/50'} />
                    {env}
                    {on ? <Check className="size-3.5 text-fg-muted" /> : null}
                  </button>
                )
              })}

              {adding ? (
                <Input
                  value={customEnv}
                  onChange={(e) => setCustomEnv(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addCustom()
                    }
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      setAdding(false)
                      setCustomEnv('')
                    }
                  }}
                  onBlur={() => (customEnv.trim() ? addCustom() : setAdding(false))}
                  placeholder="qa"
                  aria-label="New environment name"
                  className="h-8 w-28 font-mono"
                  autoFocus
                  spellCheck={false}
                />
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8"
                  onClick={() => setAdding(true)}
                >
                  <Plus /> Add
                </Button>
              )}
            </div>
            <p className="text-xs text-fg-subtle">
              {chosen.length === 0
                ? 'Pick at least one environment.'
                : `${chosen.length} environment${chosen.length === 1 ? '' : 's'} will be created. You can add more later.`}
            </p>
          </fieldset>

          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {submitting ? 'Creating…' : 'Create application'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
