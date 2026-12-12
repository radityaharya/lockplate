import { z } from 'zod'
import {
  aclPolicyListDataSchema,
  aclPolicyReadDataSchema,
  capabilitiesSelfResponseSchema,
  leaseRenewResponseSchema,
  oidcAuthUrlDataSchema,
  sysHealthSchema,
  tokenSelfSchema,
  uiMountsDataSchema,
  type AclPolicy,
  type BaoAuth,
  type SysHealth,
  type TokenSelf,
  type UiMountsData,
} from '../schemas'
import { OpenBaoError, normalizeMountPath, type OpenBaoTransport } from '../transport'
import {
  parseIdentityEntityDetail,
  parseIdentityEntityList,
  parseIdentityGroupDetail,
  parseIdentityGroupList,
  parseMountRecordList,
  type AuthMethodEntry,
  type IdentityEntityDetail,
  type IdentityEntitySummary,
  type IdentityGroupDetail,
  type IdentityGroupSummary,
  type SysMountEntry,
} from './identity'

export type {
  AuthMethodEntry,
  IdentityAlias,
  IdentityEntityDetail,
  IdentityEntitySummary,
  IdentityGroupDetail,
  IdentityGroupSummary,
  SysMountEntry,
} from './identity'

// ---------------------------------------------------------------------------
// System & token
// ---------------------------------------------------------------------------

export async function health(transport: OpenBaoTransport): Promise<SysHealth> {
  // /v1/sys/health returns 200, 429, 472, 501, or 503 with valid JSON body
  const { json } = await transport.requestRaw('sys/health', {
    acceptStatuses: [200, 429, 472, 473, 501, 503],
  })
  return sysHealthSchema.parse(json)
}

export async function lookupSelf(transport: OpenBaoTransport): Promise<TokenSelf> {
  const res = await transport.requestEnvelope('auth/token/lookup-self', tokenSelfSchema)
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty token lookup response'], 'auth/token/lookup-self')
  }
  return res.data
}

export async function renewSelf(transport: OpenBaoTransport, increment?: string): Promise<BaoAuth> {
  const res = await transport.requestEnvelope('auth/token/renew-self', z.unknown(), {
    method: 'POST',
    body: increment ? { increment } : {},
  })
  if (!res.auth) {
    throw new OpenBaoError(
      500,
      ['Token renewal did not return auth metadata'],
      'auth/token/renew-self',
    )
  }
  return res.auth
}

export async function revokeSelf(transport: OpenBaoTransport): Promise<void> {
  await transport.requestVoid('auth/token/revoke-self', { method: 'POST' })
}

// ---------------------------------------------------------------------------
// OIDC
// ---------------------------------------------------------------------------

export async function getOidcAuthUrl(
  transport: OpenBaoTransport,
  params: {
    mount: string
    role?: string
    redirectUri: string
    clientNonce: string
  },
): Promise<string> {
  const mount = transport.encodePathSegments(
    normalizeMountPath(params.mount || 'oidc'),
    'auth/oidc/auth_url',
  )
  const res = await transport.requestEnvelope(
    `auth/${mount}/oidc/auth_url`,
    oidcAuthUrlDataSchema,
    {
      method: 'POST',
      body: {
        role: params.role?.trim() || undefined,
        redirect_uri: params.redirectUri,
        client_nonce: params.clientNonce,
      },
    },
  )
  if (!res.data?.auth_url) {
    throw new OpenBaoError(
      500,
      ['OpenBao did not return an OIDC auth_url'],
      `auth/${mount}/oidc/auth_url`,
    )
  }
  return res.data.auth_url
}

export async function exchangeOidcCallback(
  transport: OpenBaoTransport,
  params: {
    mount: string
    code: string
    state: string
    clientNonce: string
  },
): Promise<BaoAuth> {
  const mount = transport.encodePathSegments(
    normalizeMountPath(params.mount || 'oidc'),
    'auth/oidc/callback',
  )
  const qs = new URLSearchParams({
    code: params.code,
    state: params.state,
    client_nonce: params.clientNonce,
  })
  const res = await transport.requestEnvelope(
    `auth/${mount}/oidc/callback?${qs.toString()}`,
    z.unknown(),
  )
  if (!res.auth) {
    throw new OpenBaoError(
      401,
      ['OIDC callback did not return a client token'],
      `auth/${mount}/oidc/callback`,
    )
  }
  return res.auth
}

// ---------------------------------------------------------------------------
// Username/password & AppRole
// ---------------------------------------------------------------------------

export async function loginUserpass(
  transport: OpenBaoTransport,
  params: {
    mount?: string
    username: string
    password: string
  },
): Promise<BaoAuth> {
  const mount = transport.encodePathSegments(
    normalizeMountPath(params.mount || 'userpass'),
    'auth/userpass/login',
  )
  const trimmedUsername = params.username.trim()
  if (!trimmedUsername) {
    throw new OpenBaoError(400, ['Username is required'], 'auth/userpass/login')
  }
  const username = encodeURIComponent(trimmedUsername)
  const path = `auth/${mount}/login/${username}`
  const res = await transport.requestEnvelope(path, z.unknown(), {
    method: 'POST',
    body: { password: params.password },
  })
  if (!res.auth || !res.auth.client_token) {
    throw new OpenBaoError(401, ['Userpass login did not return a client token'], path)
  }
  return res.auth
}

export async function loginLdap(
  transport: OpenBaoTransport,
  params: {
    mount?: string
    username: string
    password: string
  },
): Promise<BaoAuth> {
  const mount = transport.encodePathSegments(
    normalizeMountPath(params.mount || 'ldap'),
    'auth/ldap/login',
  )
  const trimmedUsername = params.username.trim()
  if (!trimmedUsername) {
    throw new OpenBaoError(400, ['Username is required'], 'auth/ldap/login')
  }
  const username = encodeURIComponent(trimmedUsername)
  const path = `auth/${mount}/login/${username}`
  const res = await transport.requestEnvelope(path, z.unknown(), {
    method: 'POST',
    body: { password: params.password },
  })
  if (!res.auth || !res.auth.client_token) {
    throw new OpenBaoError(401, ['LDAP login did not return a client token'], path)
  }
  return res.auth
}

export async function loginAppRole(
  transport: OpenBaoTransport,
  params: {
    mount?: string
    roleId: string
    secretId?: string
  },
): Promise<BaoAuth> {
  const mount = transport.encodePathSegments(
    normalizeMountPath(params.mount || 'approle'),
    'auth/approle/login',
  )
  const roleId = params.roleId.trim()
  if (!roleId) {
    throw new OpenBaoError(400, ['Role ID is required'], 'auth/approle/login')
  }
  const path = `auth/${mount}/login`
  const body: Record<string, string> = { role_id: roleId }
  if (params.secretId?.trim()) {
    body.secret_id = params.secretId.trim()
  }
  const res = await transport.requestEnvelope(path, z.unknown(), {
    method: 'POST',
    body,
  })
  if (!res.auth || !res.auth.client_token) {
    throw new OpenBaoError(401, ['AppRole login did not return a client token'], path)
  }
  return res.auth
}

// ---------------------------------------------------------------------------
// Mounts, capabilities & policies
// ---------------------------------------------------------------------------

export async function uiMounts(transport: OpenBaoTransport): Promise<UiMountsData> {
  const res = await transport.requestEnvelope('sys/internal/ui/mounts', uiMountsDataSchema)
  return res.data ?? { secret: {}, auth: {} }
}

export async function capabilitiesSelf(
  transport: OpenBaoTransport,
  paths: string[],
): Promise<Record<string, string[]>> {
  if (paths.length === 0) return {}
  const { json } = await transport.requestRaw('sys/capabilities-self', {
    method: 'POST',
    body: { paths },
  })

  const parsed = capabilitiesSelfResponseSchema.parse(json)
  const map: Record<string, string[]> = {}
  const dataObj = parsed.data

  if (dataObj && typeof dataObj === 'object') {
    for (const path of paths) {
      const val = dataObj[path]
      if (Array.isArray(val)) {
        map[path] = val.filter((item): item is string => typeof item === 'string')
      }
    }
    if (Object.keys(map).length === 0 && Array.isArray(dataObj.capabilities)) {
      const caps = dataObj.capabilities.filter((item): item is string => typeof item === 'string')
      for (const path of paths) map[path] = caps
    }
  }

  if (Object.keys(map).length === 0 && parsed.capabilities) {
    for (const path of paths) map[path] = parsed.capabilities
  }

  return map
}

export async function listPolicies(transport: OpenBaoTransport): Promise<string[]> {
  try {
    const res = await transport.requestEnvelope(
      'sys/policies/acl?list=true',
      aclPolicyListDataSchema,
    )
    return res.data?.keys ?? res.data?.policies ?? []
  } catch (err) {
    if (err instanceof OpenBaoError && err.isNotFound) return []
    throw err
  }
}

export async function readPolicy(transport: OpenBaoTransport, name: string): Promise<AclPolicy> {
  const res = await transport.requestEnvelope(
    `sys/policies/acl/${encodeURIComponent(name)}`,
    aclPolicyReadDataSchema,
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['Policy not found'], `sys/policies/acl/${name}`)
  }
  return res.data
}

export async function writePolicy(
  transport: OpenBaoTransport,
  name: string,
  policy: string,
): Promise<void> {
  await transport.requestVoid(`sys/policies/acl/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: { policy },
  })
}

export async function deletePolicy(transport: OpenBaoTransport, name: string): Promise<void> {
  await transport.requestVoid(`sys/policies/acl/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  })
}

// ---------------------------------------------------------------------------
// Leases
// ---------------------------------------------------------------------------

export async function renewLease(
  transport: OpenBaoTransport,
  leaseId: string,
  increment?: number,
): Promise<{
  leaseId: string
  leaseDuration: number
  renewable: boolean
}> {
  const { json } = await transport.requestRaw('sys/leases/renew', {
    method: 'PUT',
    body: {
      lease_id: leaseId,
      ...(increment !== undefined ? { increment } : {}),
    },
  })
  const parsed = leaseRenewResponseSchema.parse(json)
  return {
    leaseId: parsed.lease_id,
    leaseDuration: parsed.lease_duration,
    renewable: parsed.renewable,
  }
}

export async function revokeLease(transport: OpenBaoTransport, leaseId: string): Promise<void> {
  await transport.requestVoid('sys/leases/revoke', {
    method: 'PUT',
    body: { lease_id: leaseId },
  })
}

// ---------------------------------------------------------------------------
// Identity, auth methods & system mounts
// ---------------------------------------------------------------------------

export async function listIdentityEntities(
  transport: OpenBaoTransport,
): Promise<IdentityEntitySummary[]> {
  try {
    const res = await transport.requestEnvelope(
      'identity/entity/id?list=true',
      z.record(z.string(), z.unknown()),
    )
    return parseIdentityEntityList(res.data)
  } catch (err) {
    if (err instanceof OpenBaoError && err.isNotFound) return []
    throw err
  }
}

export async function readIdentityEntity(
  transport: OpenBaoTransport,
  id: string,
): Promise<IdentityEntityDetail> {
  const res = await transport.requestEnvelope(
    `identity/entity/id/${encodeURIComponent(id)}`,
    z.record(z.string(), z.unknown()),
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['Identity entity not found'], `identity/entity/id/${id}`)
  }
  return parseIdentityEntityDetail(res.data)
}

export async function listIdentityGroups(
  transport: OpenBaoTransport,
): Promise<IdentityGroupSummary[]> {
  try {
    const res = await transport.requestEnvelope(
      'identity/group/id?list=true',
      z.record(z.string(), z.unknown()),
    )
    return parseIdentityGroupList(res.data)
  } catch (err) {
    if (err instanceof OpenBaoError && err.isNotFound) return []
    throw err
  }
}

export async function readIdentityGroup(
  transport: OpenBaoTransport,
  id: string,
): Promise<IdentityGroupDetail> {
  const res = await transport.requestEnvelope(
    `identity/group/id/${encodeURIComponent(id)}`,
    z.record(z.string(), z.unknown()),
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['Identity group not found'], `identity/group/id/${id}`)
  }
  return parseIdentityGroupDetail(res.data)
}

export async function listAuthMethods(transport: OpenBaoTransport): Promise<AuthMethodEntry[]> {
  const res = await transport.requestEnvelope('sys/auth', z.record(z.string(), z.unknown()))
  return parseMountRecordList(res.data)
}

export async function listSysMounts(transport: OpenBaoTransport): Promise<SysMountEntry[]> {
  const res = await transport.requestEnvelope('sys/mounts', z.record(z.string(), z.unknown()))
  return parseMountRecordList(res.data)
}

export async function createIdentityGroup(
  transport: OpenBaoTransport,
  name: string,
): Promise<void> {
  await transport.requestVoid('identity/group', {
    method: 'POST',
    body: { name },
  })
}
