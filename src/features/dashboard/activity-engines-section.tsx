import type { UseQueryResult } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { EnvLabel, Section, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import type { DiscoveredMount } from '@/lib/openbao/queries'
import { formatRelativeTime } from '@/lib/utils'

export interface ActivityItem {
  id: string
  app: string
  env: string
  version: number
  timestamp: string
  timestampMs: number
  kind: 'written' | 'deleted' | 'destroyed'
}

interface RecentChangesSectionProps {
  recentChanges: ActivityItem[]
  changesPending: boolean
  primaryKvMount: string
}

export function RecentChangesSection({
  recentChanges,
  changesPending,
  primaryKvMount,
}: RecentChangesSectionProps) {
  const navigate = useNavigate()

  return (
    <Section title="Recent changes" className="mt-8">
      {changesPending && recentChanges.length === 0 ? (
        <TableShell aria-hidden>
          <Table>
            <tbody>
              {[0, 1, 2, 3].map((i) => (
                <Tr key={i}>
                  <Td className="hidden sm:table-cell">
                    <Skeleton className="h-4 w-12" />
                  </Td>
                  <Td>
                    <span className="flex items-center gap-3">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="hidden h-4 w-20 sm:block" />
                    </span>
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-20" />
                  </Td>
                  <Td />
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      ) : recentChanges.length === 0 ? (
        <p className="text-sm text-fg-muted">No changes yet.</p>
      ) : (
        <TableShell>
          <Table className="[table-layout:auto] sm:[table-layout:fixed]">
            <THead className="hidden sm:table-header-group">
              <Tr>
                <Th className="hidden w-24 sm:table-cell">When</Th>
                <Th>Application</Th>
                <Th className="w-28 sm:w-35">Change</Th>
                <Th className="w-10" aria-label="" />
              </Tr>
            </THead>
            <tbody>
              {recentChanges.map((item) => (
                <Tr
                  key={item.id}
                  interactive
                  className="h-auto sm:h-10"
                  title={new Date(item.timestamp).toLocaleString()}
                  onClick={() =>
                    void navigate({
                      to: '/apps/$mount/$app',
                      params: { mount: primaryKvMount, app: item.app },
                    })
                  }
                >
                  <Td className="hidden py-3 whitespace-nowrap text-sm text-fg-muted tabular-nums sm:table-cell sm:py-0">
                    {formatRelativeTime(item.timestamp)}
                  </Td>
                  <Td className="max-w-80 py-3 sm:py-0">
                    <span className="flex min-w-0 items-center gap-3">
                      <Link
                        to="/apps/$mount/$app"
                        params={{ mount: primaryKvMount, app: item.app }}
                        onClick={(e) => e.stopPropagation()}
                        className="min-w-0 truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        {item.app}
                      </Link>
                      <EnvLabel env={item.env} className="hidden shrink-0 sm:inline-flex" />
                    </span>
                    <span className="mt-1 flex items-center gap-2 text-xs text-fg-subtle sm:hidden">
                      <span className="whitespace-nowrap tabular-nums">
                        {formatRelativeTime(item.timestamp)}
                      </span>
                      <EnvLabel env={item.env} className="text-xs whitespace-nowrap" />
                    </span>
                  </Td>
                  <Td className="py-3 whitespace-nowrap text-sm text-fg-muted sm:py-0">
                    <span className="font-mono tabular-nums">v{item.version}</span> {item.kind}
                  </Td>
                  <Td className="py-3 text-right sm:py-0">
                    <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      )}
    </Section>
  )
}

type ListQuery = UseQueryResult<string[], Error>

interface EnginesSectionProps {
  categorized: {
    transit: DiscoveredMount[]
    pki: DiscoveredMount[]
    database: DiscoveredMount[]
  }
  transitKeyQueries: ListQuery[]
  pkiRoleQueries: ListQuery[]
  pkiCertQueries: ListQuery[]
  dbRoleQueries: ListQuery[]
  enginesPending: boolean
}

export function EnginesSection({
  categorized,
  transitKeyQueries,
  pkiRoleQueries,
  pkiCertQueries,
  dbRoleQueries,
  enginesPending,
}: EnginesSectionProps) {
  const navigate = useNavigate()
  const hasEngines =
    categorized.transit.length + categorized.pki.length + categorized.database.length > 0

  return (
    <Section title="Engines" className="mt-8">
      {enginesPending ? (
        <TableShell aria-hidden>
          <Table>
            <tbody>
              {[0, 1, 2].map((i) => (
                <Tr key={i}>
                  <Td>
                    <Skeleton className="h-4 w-20" />
                  </Td>
                  <Td className="hidden sm:table-cell">
                    <Skeleton className="h-4 w-16" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-32" />
                  </Td>

                  <Td />
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      ) : !hasEngines ? (
        <p className="text-sm text-fg-muted">No engines mounted.</p>
      ) : (
        <TableShell>
          <Table className="[table-layout:fixed]">
            <THead>
              <Tr>
                <Th className="w-32 sm:w-44">Engine</Th>
                <Th className="hidden w-28 sm:table-cell">Type</Th>
                <Th>Contents</Th>
                <Th className="w-10" aria-label="" />
              </Tr>
            </THead>
            <tbody>
              {categorized.transit.map((m, i) => {
                const q = transitKeyQueries[i]
                return (
                  <Tr
                    key={`transit-${m.mount}`}
                    interactive
                    onClick={() =>
                      void navigate({
                        to: '/engines/transit/$mount',
                        params: { mount: m.mount },
                      })
                    }
                  >
                    <Td className="max-w-40">
                      <Link
                        to="/engines/transit/$mount"
                        params={{ mount: m.mount }}
                        onClick={(e) => e.stopPropagation()}
                        className="block truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        {m.mount}/
                      </Link>
                    </Td>
                    <Td className="hidden text-sm text-fg sm:table-cell">Transit</Td>
                    <Td>
                      {q?.isPending ? (
                        <Skeleton className="h-4 w-16" />
                      ) : q?.isError ? (
                        <span className="text-fg-subtle">—</span>
                      ) : (
                        <span className="text-sm whitespace-normal text-fg-muted tabular-nums sm:whitespace-nowrap">
                          {(q?.data ?? []).length} keys
                        </span>
                      )}
                    </Td>

                    <Td className="text-right">
                      <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                    </Td>
                  </Tr>
                )
              })}
              {categorized.pki.map((m, i) => {
                const rolesQ = pkiRoleQueries[i]
                const certsQ = pkiCertQueries[i]
                const pending = Boolean(rolesQ?.isPending || certsQ?.isPending)
                const parts: string[] = []
                if (rolesQ && !rolesQ.isError && rolesQ.data) {
                  parts.push(`${rolesQ.data.length} ${rolesQ.data.length === 1 ? 'role' : 'roles'}`)
                }
                if (certsQ && !certsQ.isError && certsQ.data) {
                  parts.push(
                    `${certsQ.data.length} ${certsQ.data.length === 1 ? 'certificate' : 'certificates'}`,
                  )
                }
                return (
                  <Tr
                    key={`pki-${m.mount}`}
                    interactive
                    onClick={() =>
                      void navigate({
                        to: '/engines/pki/$mount',
                        params: { mount: m.mount },
                      })
                    }
                  >
                    <Td className="max-w-40">
                      <Link
                        to="/engines/pki/$mount"
                        params={{ mount: m.mount }}
                        onClick={(e) => e.stopPropagation()}
                        className="block truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        {m.mount}/
                      </Link>
                    </Td>
                    <Td className="hidden text-sm text-fg sm:table-cell">PKI</Td>
                    <Td>
                      {pending ? (
                        <Skeleton className="h-4 w-32" />
                      ) : parts.length === 0 ? (
                        <span className="text-fg-subtle">—</span>
                      ) : (
                        <span className="text-sm whitespace-normal text-fg-muted tabular-nums sm:whitespace-nowrap">
                          {parts.join(' · ')}
                        </span>
                      )}
                    </Td>

                    <Td className="text-right">
                      <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                    </Td>
                  </Tr>
                )
              })}
              {categorized.database.map((m, i) => {
                const q = dbRoleQueries[i]
                return (
                  <Tr
                    key={`database-${m.mount}`}
                    interactive
                    onClick={() =>
                      void navigate({
                        to: '/engines/database/$mount',
                        params: { mount: m.mount },
                      })
                    }
                  >
                    <Td className="max-w-40">
                      <Link
                        to="/engines/database/$mount"
                        params={{ mount: m.mount }}
                        onClick={(e) => e.stopPropagation()}
                        className="block truncate font-mono text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        {m.mount}/
                      </Link>
                    </Td>
                    <Td className="hidden text-sm text-fg sm:table-cell">Database</Td>
                    <Td>
                      {q?.isPending ? (
                        <Skeleton className="h-4 w-16" />
                      ) : q?.isError ? (
                        <span className="text-fg-subtle">—</span>
                      ) : (
                        <span className="text-sm whitespace-normal text-fg-muted tabular-nums sm:whitespace-nowrap">
                          {(q?.data ?? []).length} roles
                        </span>
                      )}
                    </Td>

                    <Td className="text-right">
                      <ChevronRight className="ml-auto size-4 text-fg-subtle" aria-hidden />
                    </Td>
                  </Tr>
                )
              })}
            </tbody>
          </Table>
        </TableShell>
      )}
    </Section>
  )
}
