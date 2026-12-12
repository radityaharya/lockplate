import type { UseQueryResult } from '@tanstack/react-query'
import {
  Dot,
  Page,
  PropertyList,
  Section,
  Table,
  TableShell,
  Td,
  Th,
  THead,
  Tr,
} from '@/components/layout/page'
import { Skeleton } from '@/components/ui/skeleton'
import type { SysHealth, TokenSelf } from '@/lib/openbao/schemas'

export function HomePending() {
  return (
    <Page>
      <div className="flex items-start justify-between gap-6">
        <Skeleton className="h-7 w-24" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-40" />
        </div>
      </div>

      <Section title={<Skeleton className="h-5 w-32" />} className="mt-8">
        <TableShell>
          <Table>
            <THead>
              <Tr>
                <Th>Name</Th>
                {[0, 1, 2].map((i) => (
                  <Th key={i} className="hidden sm:table-cell">
                    <Skeleton className="h-3 w-16" />
                  </Th>
                ))}
                <Th className="hidden md:table-cell">Updated</Th>
                <Th className="w-10" />
              </Tr>
            </THead>
            <tbody aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <Tr key={i}>
                  <Td>
                    <Skeleton className="h-4 w-28" />
                  </Td>
                  {[0, 1, 2].map((j) => (
                    <Td key={j} className="hidden sm:table-cell">
                      <Skeleton className="h-4 w-6" />
                    </Td>
                  ))}
                  <Td className="hidden md:table-cell">
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td />
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
      </Section>

      <Section title={<Skeleton className="h-5 w-36" />} className="mt-8">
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
      </Section>

      <Section title={<Skeleton className="h-5 w-20" />} className="mt-8">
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
      </Section>

      <Section title={<Skeleton className="h-5 w-16" />} className="mt-8">
        <div className="grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      </Section>
    </Page>
  )
}

interface ServerSummarySectionProps {
  healthQuery: UseQueryResult<SysHealth, Error>
  tokenInfo: TokenSelf | undefined
  tokenIsLoading: boolean
}

export function ServerSummarySection({
  healthQuery,
  tokenInfo,
  tokenIsLoading,
}: ServerSummarySectionProps) {
  return (
    <Section title="Server" className="mt-8">
      <PropertyList
        columns={3}
        items={[
          {
            label: 'Version',
            mono: true,
            value: healthQuery.isPending ? (
              <Skeleton className="h-4 w-16" />
            ) : healthQuery.data ? (
              `v${healthQuery.data.version}`
            ) : (
              '—'
            ),
          },
          {
            label: 'Cluster',
            mono: true,
            value: healthQuery.isPending ? (
              <Skeleton className="h-4 w-32" />
            ) : healthQuery.data?.cluster_name ? (
              healthQuery.data.cluster_name
            ) : (
              '—'
            ),
          },
          {
            label: 'Status',
            value: healthQuery.isPending ? (
              <Skeleton className="h-4 w-20" />
            ) : healthQuery.data ? (
              <span className="inline-flex items-center gap-1.5">
                <Dot className={healthQuery.data.sealed ? 'bg-warning' : 'bg-success'} />
                {healthQuery.data.sealed ? 'Sealed' : 'Unsealed'}
              </span>
            ) : (
              '—'
            ),
          },
          {
            label: 'Signed in as',
            value:
              tokenIsLoading && !tokenInfo ? (
                <Skeleton className="h-4 w-28" />
              ) : tokenInfo ? (
                <span className="truncate">
                  {tokenInfo.display_name || 'token'}
                  {tokenInfo.policies.includes('root') ? (
                    <span className="text-fg-subtle"> (root)</span>
                  ) : tokenInfo.policies.length > 0 ? (
                    <span className="text-fg-subtle"> ({tokenInfo.policies.join(', ')})</span>
                  ) : null}
                </span>
              ) : (
                '—'
              ),
          },
        ]}
      />
      {healthQuery.isError ? (
        <p className="text-sm text-danger">Couldn’t load server status.</p>
      ) : null}
    </Section>
  )
}
