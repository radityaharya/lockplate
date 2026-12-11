import { queryOptions } from '@tanstack/react-query'
import type { OpenBaoClient } from './client'
import { normalizeMountPath, normalizeSubPath } from '../utils'

export const baoQueryKeys = {
  all: ['bao'] as const,
  health: () => [...baoQueryKeys.all, 'health'] as const,
  self: () => [...baoQueryKeys.all, 'self'] as const,
  mounts: () => [...baoQueryKeys.all, 'mounts'] as const,
  capabilities: (paths: readonly string[]) =>
    [...baoQueryKeys.all, 'capabilities', ...paths] as const,
  policies: () => [...baoQueryKeys.all, 'policies'] as const,
  policy: (name: string) => [...baoQueryKeys.all, 'policy', name] as const,
  kvList: (mount: string, subPath: string) =>
    [
      ...baoQueryKeys.all,
      'kv',
      'list',
      normalizeMountPath(mount),
      normalizeSubPath(subPath),
    ] as const,
  kvSecret: (mount: string, subPath: string, version?: number) =>
    [
      ...baoQueryKeys.all,
      'kv',
      'secret',
      normalizeMountPath(mount),
      normalizeSubPath(subPath),
      version ?? 'latest',
    ] as const,
  kvMetadata: (mount: string, subPath: string) =>
    [
      ...baoQueryKeys.all,
      'kv',
      'metadata',
      normalizeMountPath(mount),
      normalizeSubPath(subPath),
    ] as const,
  transitKeys: (mount: string) =>
    [...baoQueryKeys.all, 'transit', 'keys', normalizeMountPath(mount)] as const,
  transitKey: (mount: string, name: string) =>
    [...baoQueryKeys.all, 'transit', 'key', normalizeMountPath(mount), name] as const,
  pkiRoles: (mount: string) =>
    [...baoQueryKeys.all, 'pki', 'roles', normalizeMountPath(mount)] as const,
  pkiRole: (mount: string, name: string) =>
    [...baoQueryKeys.all, 'pki', 'role', normalizeMountPath(mount), name] as const,
  pkiCerts: (mount: string) =>
    [...baoQueryKeys.all, 'pki', 'certs', normalizeMountPath(mount)] as const,
  pkiCert: (mount: string, serial: string) =>
    [...baoQueryKeys.all, 'pki', 'cert', normalizeMountPath(mount), serial] as const,
  dbRoles: (mount: string) =>
    [...baoQueryKeys.all, 'database', 'roles', normalizeMountPath(mount)] as const,
  dbRole: (mount: string, name: string) =>
    [...baoQueryKeys.all, 'database', 'role', normalizeMountPath(mount), name] as const,
  // --- Access control keys — added block ---
  authMethods: () => [...baoQueryKeys.all, 'access', 'auth-methods'] as const,
  sysMounts: () => [...baoQueryKeys.all, 'access', 'sys-mounts'] as const,
  identityEntities: () => [...baoQueryKeys.all, 'access', 'identity-entities'] as const,
  identityEntity: (id: string) => [...baoQueryKeys.all, 'access', 'identity-entity', id] as const,
  identityGroups: () => [...baoQueryKeys.all, 'access', 'identity-groups'] as const,
  identityGroup: (id: string) => [...baoQueryKeys.all, 'access', 'identity-group', id] as const,
  // --- End Access control keys added block ---
  // --- Engines keys — added block ---
  pkiIssuer: (mount: string) =>
    [...baoQueryKeys.all, 'pki', 'issuer', normalizeMountPath(mount), 'default'] as const,
  pkiCrl: (mount: string) =>
    [...baoQueryKeys.all, 'pki', 'crl', normalizeMountPath(mount)] as const,
  // --- End Engines keys added block ---
}

export const baoQueries = {
  health: (client: OpenBaoClient) =>
    queryOptions({
      queryKey: baoQueryKeys.health(),
      queryFn: () => client.health(),
      staleTime: 15_000,
      retry: 1,
    }),

  self: (client: OpenBaoClient) =>
    queryOptions({
      queryKey: baoQueryKeys.self(),
      queryFn: () => client.lookupSelf(),
      staleTime: 20_000,
    }),

  mounts: (client: OpenBaoClient) =>
    queryOptions({
      queryKey: baoQueryKeys.mounts(),
      queryFn: () => client.uiMounts(),
      staleTime: 60_000,
    }),

  capabilities: (client: OpenBaoClient, paths: string[]) =>
    queryOptions({
      queryKey: baoQueryKeys.capabilities([...paths].sort()),
      queryFn: () => client.capabilitiesSelf(paths),
      enabled: paths.length > 0,
      staleTime: 30_000,
    }),

  policies: (client: OpenBaoClient) =>
    queryOptions({
      queryKey: baoQueryKeys.policies(),
      queryFn: () => client.listPolicies(),
      staleTime: 30_000,
    }),

  policy: (client: OpenBaoClient, name: string) =>
    queryOptions({
      queryKey: baoQueryKeys.policy(name),
      queryFn: () => client.readPolicy(name),
      enabled: Boolean(name),
      staleTime: 30_000,
    }),

  kvList: (client: OpenBaoClient, mount: string, subPath = '') =>
    queryOptions({
      queryKey: baoQueryKeys.kvList(mount, subPath),
      queryFn: () => client.listKvKeys(mount, subPath),
      staleTime: 15_000,
    }),

  kvSecret: (client: OpenBaoClient, mount: string, subPath: string, version?: number) =>
    queryOptions({
      queryKey: baoQueryKeys.kvSecret(mount, subPath, version),
      queryFn: () => client.readKvSecret(mount, subPath, version),
      enabled: Boolean(mount && subPath),
      staleTime: version !== undefined ? 300_000 : 15_000,
    }),

  kvMetadata: (client: OpenBaoClient, mount: string, subPath: string) =>
    queryOptions({
      queryKey: baoQueryKeys.kvMetadata(mount, subPath),
      queryFn: () => client.readKvMetadata(mount, subPath),
      enabled: Boolean(mount && subPath),
      staleTime: 15_000,
    }),

  transitKeys: (client: OpenBaoClient, mount: string) =>
    queryOptions({
      queryKey: baoQueryKeys.transitKeys(mount),
      queryFn: () => client.listTransitKeys(mount),
      staleTime: 20_000,
    }),

  transitKey: (client: OpenBaoClient, mount: string, name: string) =>
    queryOptions({
      queryKey: baoQueryKeys.transitKey(mount, name),
      queryFn: () => client.readTransitKey(mount, name),
      enabled: Boolean(name),
      staleTime: 20_000,
    }),

  pkiRoles: (client: OpenBaoClient, mount: string) =>
    queryOptions({
      queryKey: baoQueryKeys.pkiRoles(mount),
      queryFn: () => client.listPkiRoles(mount),
      staleTime: 20_000,
    }),

  pkiRole: (client: OpenBaoClient, mount: string, name: string) =>
    queryOptions({
      queryKey: baoQueryKeys.pkiRole(mount, name),
      queryFn: () => client.readPkiRole(mount, name),
      enabled: Boolean(name),
      staleTime: 20_000,
    }),

  pkiCerts: (client: OpenBaoClient, mount: string) =>
    queryOptions({
      queryKey: baoQueryKeys.pkiCerts(mount),
      queryFn: () => client.listPkiCerts(mount),
      staleTime: 20_000,
    }),

  pkiCert: (client: OpenBaoClient, mount: string, serial: string) =>
    queryOptions({
      queryKey: baoQueryKeys.pkiCert(mount, serial),
      queryFn: () => client.readPkiCert(mount, serial),
      enabled: Boolean(serial),
      staleTime: 30_000,
    }),

  // --- Engines queries — added block ---
  pkiIssuer: (client: OpenBaoClient, mount: string) =>
    queryOptions({
      queryKey: baoQueryKeys.pkiIssuer(mount),
      queryFn: () => client.readPkiIssuer(mount),
      staleTime: 60_000,
    }),

  pkiCrl: (client: OpenBaoClient, mount: string) =>
    queryOptions({
      queryKey: baoQueryKeys.pkiCrl(mount),
      queryFn: () => client.readPkiCrlPem(mount),
      staleTime: 30_000,
    }),
  // --- End Engines queries added block ---

  dbRoles: (client: OpenBaoClient, mount: string) =>
    queryOptions({
      queryKey: baoQueryKeys.dbRoles(mount),
      queryFn: () => client.listDbRoles(mount),
      staleTime: 20_000,
    }),

  dbRole: (client: OpenBaoClient, mount: string, name: string) =>
    queryOptions({
      queryKey: baoQueryKeys.dbRole(mount, name),
      queryFn: () => client.readDbRole(mount, name),
      enabled: Boolean(name),
      staleTime: 20_000,
    }),

  // --- Access control factories — added block ---
  authMethods: (client: OpenBaoClient) =>
    queryOptions({
      queryKey: baoQueryKeys.authMethods(),
      queryFn: () => client.listAuthMethods(),
      staleTime: 60_000,
    }),

  sysMounts: (client: OpenBaoClient) =>
    queryOptions({
      queryKey: baoQueryKeys.sysMounts(),
      queryFn: () => client.listSysMounts(),
      staleTime: 60_000,
    }),

  identityEntities: (client: OpenBaoClient) =>
    queryOptions({
      queryKey: baoQueryKeys.identityEntities(),
      queryFn: () => client.listIdentityEntities(),
      staleTime: 30_000,
    }),

  identityEntity: (client: OpenBaoClient, id: string) =>
    queryOptions({
      queryKey: baoQueryKeys.identityEntity(id),
      queryFn: () => client.readIdentityEntity(id),
      enabled: Boolean(id),
      staleTime: 30_000,
    }),

  identityGroups: (client: OpenBaoClient) =>
    queryOptions({
      queryKey: baoQueryKeys.identityGroups(),
      queryFn: () => client.listIdentityGroups(),
      staleTime: 30_000,
    }),

  identityGroup: (client: OpenBaoClient, id: string) =>
    queryOptions({
      queryKey: baoQueryKeys.identityGroup(id),
      queryFn: () => client.readIdentityGroup(id),
      enabled: Boolean(id),
      staleTime: 30_000,
    }),
  // --- End Access control factories added block ---
}

export interface DiscoveredMount {
  mount: string
  type: string
  description: string
  isKvV2: boolean
}

export function categorizeMounts(
  mounts: Record<
    string,
    { type: string; description: string; options?: Record<string, unknown> | null }
  >,
): {
  kvV2: DiscoveredMount[]
  transit: DiscoveredMount[]
  pki: DiscoveredMount[]
  database: DiscoveredMount[]
  other: DiscoveredMount[]
} {
  const kvV2: DiscoveredMount[] = []
  const transit: DiscoveredMount[] = []
  const pki: DiscoveredMount[] = []
  const database: DiscoveredMount[] = []
  const other: DiscoveredMount[] = []

  for (const [rawPath, entry] of Object.entries(mounts)) {
    const mount = normalizeMountPath(rawPath)
    if (!mount || mount === 'sys' || mount === 'identity' || mount === 'cubbyhole') {
      continue
    }
    const version = entry.options?.version
    const isKvV2 = entry.type === 'kv' && (version === '2' || version === 2)
    const item: DiscoveredMount = {
      mount,
      type: entry.type,
      description: entry.description,
      isKvV2,
    }

    if (isKvV2) kvV2.push(item)
    else if (entry.type === 'transit') transit.push(item)
    else if (entry.type === 'pki') pki.push(item)
    else if (entry.type === 'database') database.push(item)
    else other.push(item)
  }

  return { kvV2, transit, pki, database, other }
}
