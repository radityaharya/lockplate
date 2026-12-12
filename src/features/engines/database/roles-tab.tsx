import { useMemo, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { ArrowRight, ChevronDown, ChevronRight, Database } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { EmptyState, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries } from '@/lib/openbao/queries'
import type { DbRole } from '@/lib/openbao/schemas'
import { formatDuration } from '@/lib/utils'

function formatRoleTtl(seconds: number): string {
  // formatDuration emits a trailing zero unit ("1h 0m"); drop it for TTLs.
  return formatDuration(seconds).replace(/ 0[smhd]$/, '')
}

export function RolesTab({
  mount,
  onGenerateCredentials,
}: {
  mount: string
  onGenerateCredentials: (role: string) => void
}) {
  const client = useOpenBaoClient()
  const [expandedRole, setExpandedRole] = useState<string | undefined>(undefined)

  const rolesQuery = useQuery(baoQueries.dbRoles(client, mount))
  const roles = useMemo(
    () => [...(rolesQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [rolesQuery.data],
  )

  const roleQueries = useQueries({
    queries: roles.map((name) => baoQueries.dbRole(client, mount, name)),
  })
  const roleByName = useMemo(() => {
    const map = new Map<string, DbRole>()
    roles.forEach((name, i) => {
      const data = roleQueries[i]?.data
      if (data) map.set(name, data)
    })
    return map
  }, [roles, roleQueries])

  if (rolesQuery.isPending) {
    return (
      <div className="overflow-x-auto">
        <TableShell className="min-w-[520px]">
          <Table>
            <THead>
              <Tr>
                <Th className="w-8" />
                <Th className="w-48">Role</Th>
                <Th className="w-44">Connection</Th>
                <Th className="w-32">Default TTL</Th>
                <Th className="w-32">Max TTL</Th>
                <Th className="w-36">Credentials</Th>
              </Tr>
            </THead>
            <tbody>
              {[0, 1].map((i) => (
                <Tr key={i}>
                  <Td />
                  <Td>
                    <Skeleton className="h-4 w-32" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-28" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td />
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      </div>
    )
  }

  if (rolesQuery.isError) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-danger" role="alert">
          {rolesQuery.error instanceof OpenBaoError && rolesQuery.error.isPermissionDenied
            ? `Permission denied listing ${mount}/roles. Check this token’s policies.`
            : rolesQuery.error instanceof Error
              ? rolesQuery.error.message
              : 'Failed to list database roles'}
        </p>
        <Button variant="secondary" size="sm" onClick={() => void rolesQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  if (roles.length === 0) {
    return (
      <EmptyState
        icon={<Database />}
        title="No database roles"
        description="Roles on this mount define the database users that can be generated."
      />
    )
  }

  const effectiveExpanded = expandedRole && roles.includes(expandedRole) ? expandedRole : undefined

  return (
    <div className="overflow-x-auto">
      <TableShell className="min-w-[520px]">
        <Table>
          <THead>
            <Tr>
              <Th className="w-8" aria-label="Expand" />
              <Th className="w-48">Role</Th>
              <Th className="w-44">Connection</Th>
              <Th className="w-32">Default TTL</Th>
              <Th className="w-32">Max TTL</Th>
              <Th className="w-36">Credentials</Th>
            </Tr>
          </THead>
          <tbody>
            {roles.map((name) => {
              const role = roleByName.get(name)
              const expanded = name === effectiveExpanded
              return (
                <RoleRowFragmentKey key={name}>
                  <Tr
                    interactive={expanded ? false : true}
                    className={expanded ? 'bg-surface-hover' : undefined}
                  >
                    <Td className="pr-0">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-label={expanded ? `Collapse ${name}` : `Expand ${name}`}
                        onClick={() => setExpandedRole(expanded ? undefined : name)}
                        className="flex size-6 cursor-pointer items-center justify-center rounded-sm text-fg-subtle outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        {expanded ? (
                          <ChevronDown className="size-4" />
                        ) : (
                          <ChevronRight className="size-4" />
                        )}
                      </button>
                    </Td>
                    <Td className="font-mono text-xs whitespace-nowrap">{name}</Td>
                    <Td className="font-mono text-xs whitespace-nowrap text-fg-muted">
                      {role?.db_name ?? '—'}
                    </Td>
                    <Td className="text-xs whitespace-nowrap tabular-nums">
                      {role ? (
                        role.default_ttl ? (
                          <span className="font-mono">{formatRoleTtl(role.default_ttl)}</span>
                        ) : (
                          <span className="text-fg-muted">System default</span>
                        )
                      ) : (
                        <span className="font-mono">—</span>
                      )}
                    </Td>
                    <Td className="text-xs whitespace-nowrap tabular-nums">
                      {role ? (
                        role.max_ttl ? (
                          <span className="font-mono">{formatRoleTtl(role.max_ttl)}</span>
                        ) : (
                          <span className="text-fg-muted">System max</span>
                        )
                      ) : (
                        <span className="font-mono">—</span>
                      )}
                    </Td>
                    <Td>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="-ml-2.5"
                        onClick={() => onGenerateCredentials(name)}
                        aria-label={`Generate credentials for ${name}`}
                      >
                        Generate
                        <ArrowRight />
                      </Button>
                    </Td>
                  </Tr>
                  {expanded ? (
                    <Tr className="bg-surface">
                      <Td colSpan={6} className="px-4 py-4">
                        {role ? (
                          <div className="space-y-4">
                            <StatementBlock
                              title="Creation statements"
                              statements={role.creation_statements}
                            />
                            <StatementBlock
                              title="Revocation statements"
                              statements={role.revocation_statements}
                              emptyLabel="Uses the plugin default revocation."
                            />
                            {role.renew_statements.length > 0 ? (
                              <StatementBlock
                                title="Renew statements"
                                statements={role.renew_statements}
                              />
                            ) : null}
                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => onGenerateCredentials(name)}
                              >
                                Generate credentials
                                <ArrowRight />
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <Skeleton className="h-24 w-full" />
                        )}
                      </Td>
                    </Tr>
                  ) : null}
                </RoleRowFragmentKey>
              )
            })}
          </tbody>
        </Table>
      </TableShell>
    </div>
  )
}

export function RoleRowFragmentKey({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

export function StatementBlock({
  title,
  statements,
  emptyLabel = 'None configured',
}: {
  title: string
  statements: string[]
  emptyLabel?: string
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm text-fg-muted">{title}</p>
      {statements.length === 0 ? (
        <p className="text-sm text-fg-subtle">{emptyLabel}</p>
      ) : (
        <CodeBlock value={statements.join('\n')} label="sql" maxHeightClass="max-h-56" />
      )}
    </div>
  )
}
