import { envDotClass } from '@/components/layout/page'
import { useMemo, useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { cn } from '@/lib/utils'
import { buildEnvSubPath } from './matrix-builder'

export interface SharePopoverProps {
  mount: string
  app: string
  environments: readonly string[]
  secretsByEnv: Record<string, Record<string, string>>
  onClose?: () => void
}

const TTL_OPTIONS = ['15m', '1h', '4h', '24h', '7d'] as const

export function SharePopover({
  mount,
  app,
  environments,
  secretsByEnv,
  onClose,
}: SharePopoverProps) {
  const client = useOpenBaoClient()
  const [env, setEnv] = useState(environments[0] ?? '')
  const [ttl, setTtl] = useState<string>('1h')
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ token: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const keys = useMemo(() => Object.keys(secretsByEnv[env] ?? {}).sort(), [env, secretsByEnv])
  const visibleKeys = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? keys.filter((k) => k.toLowerCase().includes(q)) : keys
  }, [keys, query])
  const selectedKeys = keys.filter((k) => selected[k])

  const baseUrl = typeof window !== 'undefined' ? window.location.origin.replace(/\/+$/, '') : ''

  const create = async () => {
    if (selectedKeys.length === 0 || !env) return
    setBusy(true)
    try {
      const data: Record<string, string> = {}
      for (const key of selectedKeys) {
        const v = secretsByEnv[env]?.[key]
        if (v !== undefined) data[key] = v
      }
      const wrapped = await client.wrapSecret({ data, ttl })
      setResult({ token: wrapped.token })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create share link')
    } finally {
      setBusy(false)
    }
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      toast.error('Clipboard access denied')
    }
  }

  if (result) {
    const shareUrl = `${baseUrl}/unwrap#token=${encodeURIComponent(result.token)}`
    const curl = `curl -sS -X POST -H "X-Vault-Token: ${result.token}" ${baseUrl}/v1/sys/wrapping/unwrap`
    return (
      <div className="w-[min(92vw,440px)] space-y-3">
        <p className="text-sm text-fg">
          Share created for {selectedKeys.length} {selectedKeys.length === 1 ? 'key' : 'keys'} from{' '}
          <span className="font-mono">{buildEnvSubPath(app, env)}</span>. Works once and expires
          after <span className="font-mono">{ttl}</span>.
        </p>
        <div className="space-y-1.5">
          <Label>One-time browser link</Label>
          <div className="flex items-center gap-1.5">
            <code className="min-w-0 flex-1 truncate rounded-md border border-hairline bg-surface px-2 py-1.5 font-mono text-xs text-fg">
              {shareUrl}
            </code>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void copyText(shareUrl)}
              aria-label="Copy share link"
            >
              {copied ? <Check /> : <Copy />} Copy link
            </Button>
          </div>
          <p className="text-2xs text-fg-subtle">
            Token stays in the URL hash fragment so it is never sent in server logs.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label>CLI unwrap</Label>
          <pre className="overflow-x-auto rounded-md border border-hairline bg-surface p-2 font-mono text-2xs whitespace-pre">
            {curl}
          </pre>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="xs" onClick={() => void copyText(curl)}>
              <Copy /> Copy curl
            </Button>
            <Button variant="ghost" size="xs" onClick={() => void copyText(result.token)}>
              <Copy /> Copy token
            </Button>
          </div>
        </div>
        <div className="flex justify-end">
          <Button size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="w-[min(92vw,440px)] space-y-3">
      <p className="text-sm text-fg-muted">
        One-time share via OpenBao response wrapping. The recipient unwraps with the token; it
        cannot be read twice.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label>Environment</Label>
          <Select
            value={env}
            onValueChange={(v) => {
              if (v) {
                setEnv(v)
                setSelected({})
              }
            }}
          >
            <SelectTrigger>
              <SelectValue>
                <span className="inline-flex items-center gap-1.5">
                  <span className={cn('size-1.5 rounded-full', envDotClass(env))} />
                  {env}
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {environments.map((e) => (
                <SelectItem key={e} value={e}>
                  {e}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Expires in</Label>
          <Select
            value={ttl}
            onValueChange={(v) => {
              if (v) setTtl(v)
            }}
          >
            <SelectTrigger>
              <SelectValue>{ttl}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {TTL_OPTIONS.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>Keys from {env}</Label>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter keys"
          className="font-mono"
        />
        <div className="max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-hairline p-1">
          {visibleKeys.length === 0 ? (
            <p className="px-2 py-3 text-xs text-fg-subtle">No keys in {env}.</p>
          ) : (
            visibleKeys.map((key) => (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-surface-hover"
              >
                <Checkbox
                  checked={Boolean(selected[key])}
                  onCheckedChange={(checked) =>
                    setSelected((prev) => ({ ...prev, [key]: Boolean(checked) }))
                  }
                />
                <span className="truncate font-mono text-xs">{key}</span>
              </label>
            ))
          )}
        </div>
        <p className="text-xs text-fg-subtle tabular-nums">{selectedKeys.length} selected</p>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={selectedKeys.length === 0 || busy}
          onClick={() => void create()}
        >
          {busy ? 'Creating…' : `Create share (${selectedKeys.length})`}
        </Button>
      </div>
      <p className="font-mono text-2xs text-fg-subtle">
        POST /v1/sys/wrapping/wrap · mount {mount}
      </p>
    </div>
  )
}
