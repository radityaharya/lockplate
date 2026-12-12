import { KeyRound, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { OpenBaoError } from '@/lib/openbao/client'
import type { TransitKeyInfo } from '@/lib/openbao/schemas'
import { cn } from '@/lib/utils'

export function KeysPane({
  mount,
  keys,
  filteredKeys,
  keyFilter,
  onKeyFilterChange,
  isLoading,
  isError,
  error,
  onRetry,
  infoByName,
  hasKeyInfo,
  keyColSpan,
  effectiveKey,
  onSelectKey,
  onCreateKey,
}: {
  mount: string
  keys: string[]
  filteredKeys: string[]
  keyFilter: string
  onKeyFilterChange: (value: string) => void
  isLoading: boolean
  isError: boolean
  error: Error | null
  onRetry: () => void
  infoByName: Map<string, TransitKeyInfo>
  hasKeyInfo: boolean
  keyColSpan: number
  effectiveKey: string
  onSelectKey: (name: string) => void
  onCreateKey: () => void
}) {
  return (
    <div className="flex flex-col gap-3">
      {/* Keys header (not Section) so its title shares the fixed 32px line
          box with the selected-key heading. */}
      <div className="flex h-8 items-center">
        <h2 className="text-base leading-none font-medium text-fg">Keys</h2>
      </div>
      {keys.length >= 8 ? (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input
            value={keyFilter}
            onChange={(e) => onKeyFilterChange(e.target.value)}
            placeholder="Filter keys"
            aria-label="Filter keys"
            className="pl-8"
          />
        </div>
      ) : null}

      {isLoading ? (
        <TableShell>
          <Table>
            <THead>
              <Tr>
                <Th>Key</Th>
                <Th>Type</Th>
                <Th className="text-right">Latest</Th>
              </Tr>
            </THead>
            <tbody>
              {[0, 1, 2, 3].map((i) => (
                <Tr key={i}>
                  <Td>
                    <Skeleton className="h-4 w-24" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-20" />
                  </Td>
                  <Td>
                    <Skeleton className="ml-auto h-4 w-6" />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      ) : isError ? (
        <div className="space-y-2">
          <p className="text-sm text-danger" role="alert">
            {error instanceof OpenBaoError && error.isPermissionDenied
              ? `Permission denied listing ${mount}/keys. Check this token’s policies.`
              : error instanceof Error
                ? error.message
                : 'Failed to list transit keys'}
          </p>
          <Button variant="secondary" size="sm" onClick={() => onRetry()}>
            Retry
          </Button>
        </div>
      ) : keys.length === 0 ? (
        <EmptyState
          icon={<KeyRound />}
          title="No transit keys"
          description="Create a key to encrypt, sign, or compute HMACs with it."
          action={
            <Button size="sm" onClick={() => onCreateKey()}>
              <Plus />
              Create key
            </Button>
          }
        />
      ) : (
        <TableShell>
          <Table>
            <THead>
              <Tr>
                <Th>Key</Th>
                {hasKeyInfo ? (
                  <>
                    <Th>Type</Th>
                    <Th className="text-right">Latest</Th>
                  </>
                ) : null}
              </Tr>
            </THead>
            <tbody>
              {filteredKeys.length === 0 ? (
                <Tr>
                  <Td colSpan={keyColSpan} className="py-6 text-center text-sm text-fg-subtle">
                    No keys match “{keyFilter.trim()}”
                  </Td>
                </Tr>
              ) : (
                filteredKeys.map((name) => {
                  const info = infoByName.get(name)
                  const active = name === effectiveKey
                  return (
                    <Tr key={name} interactive className={active ? 'bg-surface-hover' : undefined}>
                      <Td>
                        <button
                          type="button"
                          onClick={() => onSelectKey(name)}
                          aria-current={active ? 'true' : undefined}
                          className={cn(
                            'block w-full cursor-pointer truncate text-left font-mono outline-none focus-visible:text-accent',
                            active ? 'text-fg' : 'text-fg-muted',
                          )}
                        >
                          {name}
                        </button>
                      </Td>
                      {hasKeyInfo ? (
                        <>
                          <Td className={cn('font-mono', active ? 'text-fg' : 'text-fg-subtle')}>
                            {info?.type ?? '—'}
                          </Td>
                          <Td
                            className={cn(
                              'text-right font-mono tabular-nums',
                              active ? 'text-fg' : 'text-fg-subtle',
                            )}
                          >
                            {info ? `v${info.latest_version}` : '—'}
                          </Td>
                        </>
                      ) : null}
                    </Tr>
                  )
                })
              )}
            </tbody>
          </Table>
        </TableShell>
      )}
    </div>
  )
}
