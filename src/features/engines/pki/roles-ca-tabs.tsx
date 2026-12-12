import { useMemo, useState } from 'react'
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { ArrowRight, ChevronDown, ChevronRight, Download, KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import {
  EmptyState,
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
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { OpenBaoError } from '@/lib/openbao/client'
import { baoQueries } from '@/lib/openbao/queries'
import type { PkiRole } from '@/lib/openbao/schemas'
import { parseCertPem } from './cert-parser'
import { downloadTextFile, formatTtlValue, yesNo } from './shared'

export function RolesTab({
  mount,
  onIssueWithRole,
}: {
  mount: string
  onIssueWithRole: (role: string) => void
}) {
  const client = useOpenBaoClient()
  const [expandedRole, setExpandedRole] = useState<string | undefined>(undefined)

  const rolesQuery = useQuery(baoQueries.pkiRoles(client, mount))
  const roles = useMemo(
    () => [...(rolesQuery.data ?? [])].sort((a, b) => a.localeCompare(b)),
    [rolesQuery.data],
  )

  const roleQueries = useQueries({
    queries: roles.map((name) => baoQueries.pkiRole(client, mount, name)),
  })
  const roleByName = useMemo(() => {
    const map = new Map<string, PkiRole>()
    roles.forEach((name, i) => {
      const data = roleQueries[i]?.data
      if (data) map.set(name, data)
    })
    return map
  }, [roles, roleQueries])

  if (rolesQuery.isPending) {
    return (
      <div className="overflow-x-auto">
        <TableShell className="min-w-[640px]">
          <Table>
            <THead>
              <Tr>
                <Th className="w-8" />
                <Th>Role</Th>
                <Th>Key</Th>
                <Th>Default TTL</Th>
                <Th>Max TTL</Th>
                <Th>Allowed domains</Th>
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
                    <Skeleton className="h-4 w-20" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-14" />
                  </Td>
                  <Td>
                    <Skeleton className="h-4 w-44" />
                  </Td>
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
          {rolesQuery.error instanceof Error ? rolesQuery.error.message : 'Failed to list roles'}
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
        icon={<KeyRound />}
        title="No roles"
        description="PKI roles constrain what can be issued. None are configured on this mount."
      />
    )
  }

  const effectiveExpanded = expandedRole && roles.includes(expandedRole) ? expandedRole : undefined

  return (
    <div className="overflow-x-auto">
      <TableShell className="min-w-[640px]">
        <Table>
          <THead>
            <Tr>
              <Th className="w-8" aria-label="Expand" />
              <Th>Role</Th>
              <Th>Key</Th>
              <Th>Default TTL</Th>
              <Th>Max TTL</Th>
              <Th>Allowed domains</Th>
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
                    <Td className="font-mono text-xs whitespace-nowrap text-fg-subtle">
                      {role ? `${role.key_type || 'rsa'} ${role.key_bits ?? 2048}` : '—'}
                    </Td>
                    <Td className="font-mono text-xs tabular-nums">
                      {role ? formatTtlValue(role.ttl) : '—'}
                    </Td>
                    <Td className="font-mono text-xs tabular-nums">
                      {role ? formatTtlValue(role.max_ttl) : '—'}
                    </Td>
                    <Td className="max-w-72 font-mono text-xs text-fg-subtle">
                      <span className="block truncate" title={role?.allowed_domains.join(', ')}>
                        {role && role.allowed_domains.length > 0
                          ? role.allowed_domains.join(', ')
                          : role?.allow_any_name
                            ? 'Any'
                            : '—'}
                      </span>
                    </Td>
                  </Tr>
                  {expanded ? (
                    <Tr className="bg-surface">
                      <Td colSpan={6} className="px-4 py-4">
                        {role ? (
                          <div className="space-y-3">
                            <PropertyList
                              columns={3}
                              items={[
                                { label: 'Key type', value: role.key_type || 'rsa', mono: true },
                                {
                                  label: 'Key bits',
                                  value: String(role.key_bits ?? 2048),
                                  mono: true,
                                },
                                {
                                  label: 'Default TTL',
                                  value: formatTtlValue(role.ttl),
                                  mono: true,
                                },
                                {
                                  label: 'Max TTL',
                                  value: formatTtlValue(role.max_ttl),
                                  mono: true,
                                },
                                {
                                  label: 'Allowed domains',
                                  value:
                                    role.allowed_domains.length > 0
                                      ? role.allowed_domains.join(', ')
                                      : role.allow_any_name
                                        ? 'Any'
                                        : '—',
                                  mono: true,
                                },
                                { label: 'Subdomains', value: yesNo(role.allow_subdomains) },
                                { label: 'Bare domains', value: yesNo(role.allow_bare_domains) },
                                { label: 'IP SANs', value: yesNo(role.allow_ip_sans) },
                                { label: 'Localhost', value: yesNo(role.allow_localhost) },
                                {
                                  label: 'Wildcards',
                                  value: yesNo(role.allow_wildcard_certificates),
                                },
                                { label: 'Any name', value: yesNo(role.allow_any_name) },
                              ]}
                            />
                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => onIssueWithRole(name)}
                              >
                                Issue with this role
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

function RoleRowFragmentKey({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

export function CaTab({ mount }: { mount: string }) {
  const client = useOpenBaoClient()

  const issuerQuery = useQuery(baoQueries.pkiIssuer(client, mount))
  const crlQuery = useQuery({
    ...baoQueries.pkiCrl(client, mount),
    placeholderData: keepPreviousData,
  })

  if (issuerQuery.isPending) {
    return (
      <div className="space-y-4">
        <div className="grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-4 w-32" />
            </div>
          ))}
        </div>
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (issuerQuery.isError || !issuerQuery.data) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-danger" role="alert">
          {issuerQuery.error instanceof OpenBaoError && issuerQuery.error.isPermissionDenied
            ? `Permission denied reading the issuer. Check this token’s policies.`
            : issuerQuery.error instanceof Error
              ? issuerQuery.error.message
              : 'Failed to read issuer'}
        </p>
        <Button variant="secondary" size="sm" onClick={() => void issuerQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  const issuer = issuerQuery.data
  const summary = parseCertPem(issuer.certificate)

  return (
    <div className="space-y-6">
      <Section title={issuer.issuer_name ?? 'Issuer'}>
        <PropertyList
          columns={3}
          items={[
            {
              label: 'Issuer ID',
              value: issuer.issuer_id ?? '—',
              mono: true,
            },
            { label: 'Common name', value: summary.commonName ?? '—', mono: true },
            {
              label: 'Expires',
              value: summary.notAfter ? summary.notAfter.toLocaleDateString() : '—',
              mono: true,
            },
            { label: 'Usage', value: issuer.usage ?? '—' },
            {
              label: 'CRL distribution points',
              value:
                issuer.crl_distribution_points && issuer.crl_distribution_points.length > 0
                  ? issuer.crl_distribution_points.join(', ')
                  : '—',
              mono: true,
            },
            {
              label: 'OCSP servers',
              value:
                issuer.ocsp_servers && issuer.ocsp_servers.length > 0
                  ? issuer.ocsp_servers.join(', ')
                  : '—',
              mono: true,
            },
          ]}
        />
      </Section>

      <Section
        title="CA certificate"
        actions={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => downloadTextFile('ca.crt', issuer.certificate)}
          >
            <Download />
            Download .crt
          </Button>
        }
      >
        <CodeBlock value={issuer.certificate} label="ca.crt" maxHeightClass="max-h-64" />
      </Section>

      <Section
        title="CRL"
        description={
          <>
            Served at <span className="font-mono">{mount}/crl/pem</span>
          </>
        }
        actions={
          crlQuery.data ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => downloadTextFile('crl.pem', crlQuery.data)}
            >
              <Download />
              Download CRL
            </Button>
          ) : undefined
        }
      >
        {crlQuery.isPending ? (
          <Skeleton className="h-32 w-full" />
        ) : crlQuery.isError ? (
          <p className="text-sm text-danger" role="alert">
            {crlQuery.error instanceof Error ? crlQuery.error.message : 'Failed to load CRL'}
          </p>
        ) : crlQuery.data ? (
          <CodeBlock value={crlQuery.data} label="crl.pem" maxHeightClass="max-h-64" />
        ) : null}
      </Section>
    </div>
  )
}
