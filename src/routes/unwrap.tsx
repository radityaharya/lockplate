import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Check, Copy, Download, Eye, EyeOff, KeyRound, LockOpen, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { BrandMark } from '@/components/layout/app-shell'
import { Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { serializeSecrets } from '@/lib/env-parser'
import { OpenBaoClient, OpenBaoError } from '@/lib/openbao/client'
import { formatDuration } from '@/lib/utils'

export const Route = createFileRoute('/unwrap')({
  component: UnwrapSecretPage,
})

const MASK = '•'.repeat(12)

function extractHashToken(): string {
  if (typeof window === 'undefined') return ''
  const raw = window.location.hash.replace(/^#/, '')
  if (!raw) return ''
  const params = new URLSearchParams(raw)
  const token = params.get('token') ?? ''
  if (token) {
    // Strip the one-time token from the URL fragment so it doesn't linger in browser history.
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }
  return token.trim()
}

function UnwrapSecretPage() {
  const client = useMemo(() => new OpenBaoClient(), [])
  const [initialToken] = useState<string>(() => extractHashToken())
  const [token, setToken] = useState<string>(initialToken)
  const [submittedToken, setSubmittedToken] = useState<string>(initialToken)
  const [unwrapError, setUnwrapError] = useState<string | null>(null)
  const [unwrapping, setUnwrapping] = useState(false)
  const [unwrapped, setUnwrapped] = useState<Record<string, string> | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const lookupQuery = useQuery({
    queryKey: ['openbao', 'wrapping', 'lookup', submittedToken],
    queryFn: () => client.lookupWrappedToken(submittedToken),
    enabled: Boolean(submittedToken) && !unwrapped,
    retry: false,
    staleTime: 0,
  })

  const lookup = lookupQuery.data ?? null
  const checking = lookupQuery.isFetching
  const lookupError =
    unwrapError ??
    (lookupQuery.isError
      ? lookupQuery.error instanceof OpenBaoError
        ? 'This share token is invalid, expired, or has already been unwrapped.'
        : lookupQuery.error instanceof Error
          ? lookupQuery.error.message
          : 'Unable to verify share token'
      : null)

  function handleInspect(e: React.FormEvent) {
    e.preventDefault()
    const clean = token.trim()
    if (!clean) return
    setUnwrapError(null)
    if (clean === submittedToken) {
      void lookupQuery.refetch()
    } else {
      setSubmittedToken(clean)
    }
  }

  async function handleUnwrap() {
    const clean = (submittedToken || token).trim()
    if (!clean) return
    setUnwrapping(true)
    setUnwrapError(null)
    try {
      const data = await client.unwrapSecret(clean)
      setUnwrapped(data)
      setToken('')
      setSubmittedToken('')
      toast.success('Secret unwrapped — this one-time link is now permanently consumed')
    } catch (err) {
      setUnwrapError(
        err instanceof OpenBaoError
          ? 'Unwrap failed — the token has expired or was already consumed.'
          : err instanceof Error
            ? err.message
            : 'Unwrap failed',
      )
    } finally {
      setUnwrapping(false)
    }
  }

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey(null), 1400)
      toast.success(`Copied ${key}`)
    } catch {
      toast.error('Clipboard access denied')
    }
  }

  async function copyDotEnv() {
    if (!unwrapped) return
    try {
      await navigator.clipboard.writeText(serializeSecrets(unwrapped, 'dotenv'))
      toast.success('Copied as .env')
    } catch {
      toast.error('Clipboard access denied')
    }
  }

  function downloadDotEnv() {
    if (!unwrapped) return
    const content = `${serializeSecrets(unwrapped, 'dotenv')}\n`
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'shared-secrets.env'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const entries = unwrapped ? Object.entries(unwrapped).sort(([a], [b]) => a.localeCompare(b)) : []

  return (
    <div className="flex min-h-svh items-center justify-center bg-canvas px-4 py-12 text-fg">
      <div className="flex w-full max-w-xl flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark className="size-6" />
            <span className="text-base font-semibold tracking-tight text-fg">Lockplate</span>
          </div>
          <Link to="/login" search={{}} className="text-xs text-fg-muted hover:text-fg">
            Sign in →
          </Link>
        </div>

        <h1 className="mt-10 text-xl font-medium text-fg">Unwrap shared secret</h1>
        <p className="mt-1.5 text-sm text-fg-muted">
          OpenBao wrapping tokens work exactly once and are destroyed the moment you unwrap them.
        </p>

        {unwrapped ? (
          <div className="mt-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-fg-muted tabular-nums">
                {entries.length} {entries.length === 1 ? 'secret' : 'secrets'} unwrapped · token
                consumed
              </span>
              <div className="flex items-center gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => setRevealed((r) => !r)}>
                  {revealed ? <EyeOff /> : <Eye />}
                  {revealed ? 'Mask' : 'Reveal'}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void copyDotEnv()}>
                  <Copy /> Copy .env
                </Button>
                <Button variant="secondary" size="sm" onClick={downloadDotEnv}>
                  <Download /> .env
                </Button>
              </div>
            </div>

            <TableShell>
              <Table className="table-fixed">
                <THead>
                  <tr>
                    <Th className="w-[38%]">Key</Th>
                    <Th>Value</Th>
                    <Th className="w-12" />
                  </tr>
                </THead>
                <tbody>
                  {entries.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-8 text-center text-sm text-fg-muted">
                        Empty secret payload.
                      </td>
                    </tr>
                  ) : (
                    entries.map(([key, val]) => (
                      <Tr key={key}>
                        <Td className="truncate font-mono" title={key}>
                          {key}
                        </Td>
                        <Td
                          className="truncate font-mono text-fg-muted"
                          title={revealed ? val : undefined}
                        >
                          {revealed ? val || '(empty)' : MASK}
                        </Td>
                        <Td className="text-right">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => void copyValue(key, val)}
                            aria-label={`Copy ${key}`}
                          >
                            {copiedKey === key ? <Check /> : <Copy />}
                          </Button>
                        </Td>
                      </Tr>
                    ))
                  )}
                </tbody>
              </Table>
            </TableShell>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            <form onSubmit={handleInspect} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="unwrap-token">Wrapping token</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="unwrap-token"
                    type="password"
                    value={token}
                    onChange={(e) => {
                      setToken(e.target.value)
                      setSubmittedToken('')
                      setUnwrapError(null)
                    }}
                    placeholder="hvs.CAES…"
                    className="flex-1 font-mono"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <Button type="submit" variant="secondary" disabled={!token.trim() || checking}>
                    {checking ? 'Checking…' : 'Verify'}
                  </Button>
                </div>
              </div>
            </form>

            {lookupError ? (
              <div className="flex items-start gap-2.5 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                <span>{lookupError}</span>
              </div>
            ) : null}

            {lookup ? (
              <div className="space-y-4 rounded-lg border border-hairline bg-surface p-4">
                <div className="flex items-center gap-2 text-sm text-fg">
                  <KeyRound className="size-4 text-accent" />
                  <span>Valid one-time secret envelope ready to unwrap</span>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-fg-subtle">TTL</dt>
                    <dd className="mt-0.5 font-mono text-fg tabular-nums">
                      {lookup.creationTtl > 0 ? formatDuration(lookup.creationTtl) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Created</dt>
                    <dd className="mt-0.5 font-mono text-fg">
                      {lookup.creationTime ? new Date(lookup.creationTime).toLocaleString() : '—'}
                    </dd>
                  </div>
                </dl>
                <div className="flex items-center justify-between gap-3 border-t border-hairline pt-3">
                  <p className="text-xs text-fg-subtle">
                    Clicking unwrap destroys this token immediately.
                  </p>
                  <Button onClick={() => void handleUnwrap()} disabled={unwrapping}>
                    <LockOpen />
                    {unwrapping ? 'Unwrapping…' : 'Unwrap secret'}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )}

        <footer className="mt-10 text-[11px] text-fg-subtle/80">
          Independent UI for OpenBao. Not affiliated with or endorsed by the OpenBao project.
        </footer>
      </div>
    </div>
  )
}
