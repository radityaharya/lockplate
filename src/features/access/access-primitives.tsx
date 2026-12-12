import { Lock, RefreshCw, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, TableShell } from '@/components/layout/page'
import { OpenBaoError } from '@/lib/openbao/client'
import { copyToClipboard } from '@/lib/utils'

export const PROTECTED_POLICIES = new Set(['root', 'default'])

/** A filter input is chrome until a list is long enough to need one. */
export const FILTER_MIN_ROWS = 8

export const HCL_TEMPLATE = `path "secret/metadata/*" {
  capabilities = ["list", "read"]
}

path "secret/data/payments-api/development" {
  capabilities = ["create", "read", "update", "patch", "delete"]
}
`

export function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof OpenBaoError) return err.errors[0] ?? fallback
  if (err instanceof Error) return err.message
  return fallback
}

export function isDenied(err: unknown): boolean {
  return err instanceof OpenBaoError && err.isPermissionDenied
}

export function hasWriteCap(caps: string[] | undefined): boolean {
  if (!caps) return false
  return caps.some((cap) => ['create', 'update', 'sudo', 'root'].includes(cap))
}

export function hasDeleteCap(caps: string[] | undefined): boolean {
  if (!caps) return false
  return caps.some((cap) => ['delete', 'sudo', 'root'].includes(cap))
}

export async function copyText(text: string, done?: () => void) {
  const ok = await copyToClipboard(text)
  if (!ok) {
    toast.error('Clipboard access denied by browser')
    return
  }
  done?.()
}

export function FilterInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
}) {
  return (
    <div className="relative w-full sm:w-64">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-8 pl-8"
      />
    </div>
  )
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <TableShell>
      <div className="flex h-9 items-center gap-6 border-b border-hairline bg-surface-elevated px-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-3 w-20" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex h-10 items-center gap-6 border-t border-hairline px-3">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-3.5 w-14" />
          <Skeleton className="h-3.5 w-24" />
        </div>
      ))}
    </TableShell>
  )
}

export function DeniedState({
  title,
  description,
  action,
}: {
  title: string
  description: React.ReactNode
  action?: React.ReactNode
}) {
  return <EmptyState icon={<Lock />} title={title} description={description} action={action} />
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-row px-4 py-3">
      <p className="text-sm text-danger">{message}</p>
      <Button variant="ghost" size="sm" onClick={onRetry}>
        <RefreshCw className="size-3.5" />
        Retry
      </Button>
    </div>
  )
}

export function ScrollableTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <TableShell className="min-w-144">{children}</TableShell>
    </div>
  )
}
