import { z } from 'zod'
import { normalizeMountPath, normalizeSubPath } from '../utils'
import {
  aclPolicyListDataSchema,
  aclPolicyReadDataSchema,
  baoErrorPayloadSchema,
  baoResponseSchema,
  capabilitiesSelfResponseSchema,
  dbCredsDataSchema,
  dbListRolesDataSchema,
  dbRoleDataSchema,
  kvListDataSchema,
  kvReadDataSchema,
  kvReadMetadataSchema,
  kvWriteResultSchema,
  leaseRenewResponseSchema,
  oidcAuthUrlDataSchema,
  pkiCertReadDataSchema,
  pkiIssueDataSchema,
  pkiListDataSchema,
  pkiRevokeDataSchema,
  pkiRoleDataSchema,
  sysHealthSchema,
  tokenSelfSchema,
  transitDecryptDataSchema,
  transitEncryptDataSchema,
  transitHmacDataSchema,
  transitKeyListDataSchema,
  transitKeyReadDataSchema,
  transitSignDataSchema,
  transitVerifyDataSchema,
  uiMountsDataSchema,
  type AclPolicy,
  type BaoAuth,
  type DbRole,
  type KvMetadata,
  type KvReadSecret,
  type KvSecretVersionInfo,
  type PkiCertRecord,
  type PkiIssuedCert,
  type PkiRole,
  type SysHealth,
  type TokenSelf,
  type TransitKeyInfo,
  type UiMountsData,
} from './schemas'

export class OpenBaoError extends Error {
  readonly status: number
  readonly errors: string[]
  readonly path: string

  constructor(status: number, errors: string[], path: string) {
    const summary = errors.length > 0 ? errors.join('; ') : `HTTP ${status}`
    super(`OpenBao error (${status}) at ${path}: ${summary}`)
    this.name = 'OpenBaoError'
    this.status = status
    this.errors = errors
    this.path = path
  }

  get isNotFound(): boolean {
    return this.status === 404
  }

  get isUnauthorized(): boolean {
    return this.status === 401
  }

  get isPermissionDenied(): boolean {
    return this.status === 403
  }

  get isCasConflict(): boolean {
    if (this.status !== 400) return false
    return this.errors.some(
      (msg) =>
        msg.toLowerCase().includes('check-and-set') || msg.toLowerCase().includes('cas parameter'),
    )
  }
}

export interface OpenBaoClientConfig {
  baseUrl?: string
  token?: string
  namespace?: string
  onUnauthorized?: () => void
}

export interface DynamicDbCredentials {
  leaseId: string
  leaseDuration: number
  renewable: boolean
  username: string
  password: string
}

export class OpenBaoClient {
  private readonly baseUrl: string
  private readonly token?: string
  private readonly namespace?: string
  private readonly onUnauthorized?: () => void

  constructor(config: OpenBaoClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? '').replace(/\/$/, '')
    this.token = config.token
    this.namespace = config.namespace?.trim() || undefined
    this.onUnauthorized = config.onUnauthorized
  }

  private encodePathSegments(path: string, apiPathForError: string): string {
    const clean = path.replace(/^\/+|\/+$/g, '')
    if (!clean) return ''
    const segments = clean.split('/')
    for (const seg of segments) {
      if (seg === '.' || seg === '..') {
        throw new OpenBaoError(400, ['Invalid path segment'], apiPathForError)
      }
    }
    return segments.map((seg) => encodeURIComponent(seg)).join('/')
  }

  private buildUrl(apiPath: string): string {
    const clean = apiPath.replace(/^\//, '')
    return `${this.baseUrl}/v1/${clean}`
  }

  private async requestRaw(
    apiPath: string,
    init: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
      body?: unknown
      contentType?: string
      acceptStatuses?: number[]
    } = {},
  ): Promise<{ status: number; json: unknown }> {
    const { method = 'GET', body, contentType, acceptStatuses } = init
    const headers: Record<string, string> = {}

    if (this.token) {
      headers['X-Vault-Token'] = this.token
    }
    if (this.namespace) {
      headers['X-Vault-Namespace'] = this.namespace
    }
    if (body !== undefined) {
      headers['Content-Type'] = contentType ?? 'application/json'
    }

    const res = await fetch(this.buildUrl(apiPath), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })

    const text = await res.text()
    let json: unknown = null
    if (text) {
      try {
        json = JSON.parse(text)
      } catch {
        json = { errors: [text] }
      }
    }

    const isAccepted = acceptStatuses?.includes(res.status) ?? false
    if (!res.ok && !isAccepted) {
      const parsedErr = baoErrorPayloadSchema.safeParse(json)
      const errors = parsedErr.success ? parsedErr.data.errors : []
      const isAuthCheckEndpoint =
        apiPath === 'auth/token/lookup-self' || apiPath === 'auth/token/renew-self'
      const hasTokenFailureMsg = errors.some((e) =>
        /invalid token|bad token|token expired/i.test(e),
      )
      if (
        res.status === 401 ||
        (res.status === 403 && (isAuthCheckEndpoint || hasTokenFailureMsg))
      ) {
        this.onUnauthorized?.()
      }
      throw new OpenBaoError(res.status, errors, apiPath)
    }

    return { status: res.status, json }
  }

  private async requestEnvelope<T extends z.ZodType>(
    apiPath: string,
    dataSchema: T,
    init?: Parameters<OpenBaoClient['requestRaw']>[1],
  ): Promise<{
    data: z.infer<T> | null
    auth: BaoAuth | null
    leaseId: string
    leaseDuration: number
    renewable: boolean
    warnings: string[]
  }> {
    const { json } = await this.requestRaw(apiPath, init)
    if (json === null) {
      return {
        data: null,
        auth: null,
        leaseId: '',
        leaseDuration: 0,
        renewable: false,
        warnings: [],
      }
    }

    const parsed = baoResponseSchema(dataSchema).parse(json)
    return {
      data: parsed.data ?? null,
      auth: parsed.auth ?? null,
      leaseId: parsed.lease_id ?? '',
      leaseDuration: parsed.lease_duration ?? 0,
      renewable: parsed.renewable ?? false,
      warnings: parsed.warnings ?? [],
    }
  }

  // -------------------------------------------------------------------------
  // System & Auth
  // -------------------------------------------------------------------------

  async health(): Promise<SysHealth> {
    // /v1/sys/health returns 200, 429, 472, 501, or 503 with valid JSON body
    const { json } = await this.requestRaw('sys/health', {
      acceptStatuses: [200, 429, 472, 473, 501, 503],
    })
    return sysHealthSchema.parse(json)
  }

  async lookupSelf(): Promise<TokenSelf> {
    const res = await this.requestEnvelope('auth/token/lookup-self', tokenSelfSchema)
    if (!res.data) {
      throw new OpenBaoError(500, ['Empty token lookup response'], 'auth/token/lookup-self')
    }
    return res.data
  }

  async renewSelf(increment?: string): Promise<BaoAuth> {
    const res = await this.requestEnvelope('auth/token/renew-self', z.unknown(), {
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

  async revokeSelf(): Promise<void> {
    await this.requestRaw('auth/token/revoke-self', { method: 'POST' })
  }

  async getOidcAuthUrl(params: {
    mount: string
    role?: string
    redirectUri: string
    clientNonce: string
  }): Promise<string> {
    const mount = this.encodePathSegments(
      normalizeMountPath(params.mount || 'oidc'),
      'auth/oidc/auth_url',
    )
    const res = await this.requestEnvelope(`auth/${mount}/oidc/auth_url`, oidcAuthUrlDataSchema, {
      method: 'POST',
      body: {
        role: params.role?.trim() || undefined,
        redirect_uri: params.redirectUri,
        client_nonce: params.clientNonce,
      },
    })
    if (!res.data?.auth_url) {
      throw new OpenBaoError(
        500,
        ['OpenBao did not return an OIDC auth_url'],
        `auth/${mount}/oidc/auth_url`,
      )
    }
    return res.data.auth_url
  }

  async exchangeOidcCallback(params: {
    mount: string
    code: string
    state: string
    clientNonce: string
  }): Promise<BaoAuth> {
    const mount = this.encodePathSegments(
      normalizeMountPath(params.mount || 'oidc'),
      'auth/oidc/callback',
    )
    const qs = new URLSearchParams({
      code: params.code,
      state: params.state,
      client_nonce: params.clientNonce,
    })
    const res = await this.requestEnvelope(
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

  async loginUserpass(params: {
    mount?: string
    username: string
    password: string
  }): Promise<BaoAuth> {
    const mount = this.encodePathSegments(
      normalizeMountPath(params.mount || 'userpass'),
      'auth/userpass/login',
    )
    const trimmedUsername = params.username.trim()
    if (!trimmedUsername) {
      throw new OpenBaoError(400, ['Username is required'], 'auth/userpass/login')
    }
    const username = encodeURIComponent(trimmedUsername)
    const path = `auth/${mount}/login/${username}`
    const res = await this.requestEnvelope(path, z.unknown(), {
      method: 'POST',
      body: { password: params.password },
    })
    if (!res.auth || !res.auth.client_token) {
      throw new OpenBaoError(401, ['Userpass login did not return a client token'], path)
    }
    return res.auth
  }

  async loginLdap(params: {
    mount?: string
    username: string
    password: string
  }): Promise<BaoAuth> {
    const mount = this.encodePathSegments(
      normalizeMountPath(params.mount || 'ldap'),
      'auth/ldap/login',
    )
    const trimmedUsername = params.username.trim()
    if (!trimmedUsername) {
      throw new OpenBaoError(400, ['Username is required'], 'auth/ldap/login')
    }
    const username = encodeURIComponent(trimmedUsername)
    const path = `auth/${mount}/login/${username}`
    const res = await this.requestEnvelope(path, z.unknown(), {
      method: 'POST',
      body: { password: params.password },
    })
    if (!res.auth || !res.auth.client_token) {
      throw new OpenBaoError(401, ['LDAP login did not return a client token'], path)
    }
    return res.auth
  }

  async loginAppRole(params: {
    mount?: string
    roleId: string
    secretId?: string
  }): Promise<BaoAuth> {
    const mount = this.encodePathSegments(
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
    const res = await this.requestEnvelope(path, z.unknown(), {
      method: 'POST',
      body,
    })
    if (!res.auth || !res.auth.client_token) {
      throw new OpenBaoError(401, ['AppRole login did not return a client token'], path)
    }
    return res.auth
  }

  async uiMounts(): Promise<UiMountsData> {
    const res = await this.requestEnvelope('sys/internal/ui/mounts', uiMountsDataSchema)
    return res.data ?? { secret: {}, auth: {} }
  }

  async capabilitiesSelf(paths: string[]): Promise<Record<string, string[]>> {
    if (paths.length === 0) return {}
    const { json } = await this.requestRaw('sys/capabilities-self', {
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

  async listPolicies(): Promise<string[]> {
    try {
      const res = await this.requestEnvelope('sys/policies/acl?list=true', aclPolicyListDataSchema)
      return res.data?.keys ?? res.data?.policies ?? []
    } catch (err) {
      if (err instanceof OpenBaoError && err.isNotFound) return []
      throw err
    }
  }

  async readPolicy(name: string): Promise<AclPolicy> {
    const res = await this.requestEnvelope(
      `sys/policies/acl/${encodeURIComponent(name)}`,
      aclPolicyReadDataSchema,
    )
    if (!res.data) {
      throw new OpenBaoError(404, ['Policy not found'], `sys/policies/acl/${name}`)
    }
    return res.data
  }

  async writePolicy(name: string, policy: string): Promise<void> {
    await this.requestRaw(`sys/policies/acl/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: { policy },
    })
  }

  async deletePolicy(name: string): Promise<void> {
    await this.requestRaw(`sys/policies/acl/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    })
  }

  async renewLease(
    leaseId: string,
    increment?: number,
  ): Promise<{
    leaseId: string
    leaseDuration: number
    renewable: boolean
  }> {
    const { json } = await this.requestRaw('sys/leases/renew', {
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

  async revokeLease(leaseId: string): Promise<void> {
    await this.requestRaw('sys/leases/revoke', {
      method: 'PUT',
      body: { lease_id: leaseId },
    })
  }

  // -------------------------------------------------------------------------
  // KV v2 Engine
  // -------------------------------------------------------------------------

  async listKvKeys(mount: string, subPath = ''): Promise<string[]> {
    const cleanMount = this.encodePathSegments(normalizeMountPath(mount), `${mount}/metadata`)
    const cleanPath = this.encodePathSegments(
      normalizeSubPath(subPath),
      `${mount}/metadata/${subPath}`,
    )
    const target = cleanPath
      ? `${cleanMount}/metadata/${cleanPath}?list=true`
      : `${cleanMount}/metadata?list=true`
    try {
      const res = await this.requestEnvelope(target, kvListDataSchema)
      return res.data?.keys ?? []
    } catch (err) {
      if (err instanceof OpenBaoError && err.isNotFound) return []
      throw err
    }
  }

  async readKvSecret(mount: string, subPath: string, version?: number): Promise<KvReadSecret> {
    const cleanMount = this.encodePathSegments(normalizeMountPath(mount), `${mount}/data`)
    const cleanPath = this.encodePathSegments(normalizeSubPath(subPath), `${mount}/data/${subPath}`)
    const qs = version !== undefined ? `?version=${version}` : ''
    const res = await this.requestEnvelope(`${cleanMount}/data/${cleanPath}${qs}`, kvReadDataSchema)
    if (!res.data) {
      throw new OpenBaoError(404, ['Secret not found'], `${cleanMount}/data/${cleanPath}`)
    }
    return res.data
  }

  async readKvMetadata(mount: string, subPath: string): Promise<KvMetadata | null> {
    const cleanMount = this.encodePathSegments(normalizeMountPath(mount), `${mount}/metadata`)
    const cleanPath = this.encodePathSegments(
      normalizeSubPath(subPath),
      `${mount}/metadata/${subPath}`,
    )
    try {
      const res = await this.requestEnvelope(
        `${cleanMount}/metadata/${cleanPath}`,
        kvReadMetadataSchema,
      )
      return res.data
    } catch (err) {
      if (err instanceof OpenBaoError && (err.isNotFound || err.isPermissionDenied)) {
        return null
      }
      throw err
    }
  }

  async writeKvSecret(params: {
    mount: string
    path: string
    data: Record<string, string>
    cas?: number
  }): Promise<KvSecretVersionInfo> {
    const cleanMount = this.encodePathSegments(
      normalizeMountPath(params.mount),
      `${params.mount}/data`,
    )
    const cleanPath = this.encodePathSegments(
      normalizeSubPath(params.path),
      `${params.mount}/data/${params.path}`,
    )
    const res = await this.requestEnvelope(`${cleanMount}/data/${cleanPath}`, kvWriteResultSchema, {
      method: 'POST',
      body: {
        data: params.data,
        ...(params.cas !== undefined ? { options: { cas: params.cas } } : {}),
      },
    })
    if (!res.data) {
      throw new OpenBaoError(500, ['Empty KV write response'], `${cleanMount}/data/${cleanPath}`)
    }
    return res.data
  }

  async patchKvSecret(params: {
    mount: string
    path: string
    data: Record<string, string | null>
    cas?: number
  }): Promise<KvSecretVersionInfo> {
    const cleanMount = this.encodePathSegments(
      normalizeMountPath(params.mount),
      `${params.mount}/data`,
    )
    const cleanPath = this.encodePathSegments(
      normalizeSubPath(params.path),
      `${params.mount}/data/${params.path}`,
    )
    const res = await this.requestEnvelope(`${cleanMount}/data/${cleanPath}`, kvWriteResultSchema, {
      method: 'PATCH',
      contentType: 'application/merge-patch+json',
      body: {
        data: params.data,
        ...(params.cas !== undefined ? { options: { cas: params.cas } } : {}),
      },
    })
    if (!res.data) {
      throw new OpenBaoError(500, ['Empty KV patch response'], `${cleanMount}/data/${cleanPath}`)
    }
    return res.data
  }

  async updateKvMetadata(params: {
    mount: string
    path: string
    customMetadata?: Record<string, string | null>
    maxVersions?: number
    casRequired?: boolean
  }): Promise<void> {
    const cleanMount = this.encodePathSegments(
      normalizeMountPath(params.mount),
      `${params.mount}/metadata`,
    )
    const cleanPath = this.encodePathSegments(
      normalizeSubPath(params.path),
      `${params.mount}/metadata/${params.path}`,
    )
    await this.requestRaw(`${cleanMount}/metadata/${cleanPath}`, {
      method: 'POST',
      body: {
        ...(params.customMetadata !== undefined ? { custom_metadata: params.customMetadata } : {}),
        ...(params.maxVersions !== undefined ? { max_versions: params.maxVersions } : {}),
        ...(params.casRequired !== undefined ? { cas_required: params.casRequired } : {}),
      },
    })
  }

  async deleteKvVersions(mount: string, path: string, versions: number[]): Promise<void> {
    const cleanMount = this.encodePathSegments(normalizeMountPath(mount), `${mount}/delete`)
    const cleanPath = this.encodePathSegments(normalizeSubPath(path), `${mount}/delete/${path}`)
    await this.requestRaw(`${cleanMount}/delete/${cleanPath}`, {
      method: 'POST',
      body: { versions },
    })
  }

  async undeleteKvVersions(mount: string, path: string, versions: number[]): Promise<void> {
    const cleanMount = this.encodePathSegments(normalizeMountPath(mount), `${mount}/undelete`)
    const cleanPath = this.encodePathSegments(normalizeSubPath(path), `${mount}/undelete/${path}`)
    await this.requestRaw(`${cleanMount}/undelete/${cleanPath}`, {
      method: 'POST',
      body: { versions },
    })
  }

  async destroyKvVersions(mount: string, path: string, versions: number[]): Promise<void> {
    const cleanMount = this.encodePathSegments(normalizeMountPath(mount), `${mount}/destroy`)
    const cleanPath = this.encodePathSegments(normalizeSubPath(path), `${mount}/destroy/${path}`)
    await this.requestRaw(`${cleanMount}/destroy/${cleanPath}`, {
      method: 'POST',
      body: { versions },
    })
  }

  async deleteKvMetadata(mount: string, path: string): Promise<void> {
    const cleanMount = this.encodePathSegments(normalizeMountPath(mount), `${mount}/metadata`)
    const cleanPath = this.encodePathSegments(normalizeSubPath(path), `${mount}/metadata/${path}`)
    await this.requestRaw(`${cleanMount}/metadata/${cleanPath}`, {
      method: 'DELETE',
    })
  }

  // -------------------------------------------------------------------------
  // Response Wrapping (sys/wrapping)
  // -------------------------------------------------------------------------

  async wrapSecret(params: {
    data: Record<string, string>
    ttl: string
  }): Promise<{ token: string; ttl: number; creationTime: string }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (this.token) headers['X-Vault-Token'] = this.token
    if (this.namespace) headers['X-Vault-Namespace'] = this.namespace
    headers['X-Vault-Wrap-TTL'] = params.ttl
    const res = await fetch(this.buildUrl('sys/wrapping/wrap'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ data: params.data }),
    })
    const json: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      const parsedErr = baoErrorPayloadSchema.safeParse(json)
      throw new OpenBaoError(
        res.status,
        parsedErr.success ? parsedErr.data.errors : [],
        'sys/wrapping/wrap',
      )
    }
    const wrapInfoSchema = z.object({
      wrap_info: z
        .object({
          token: z.string(),
          ttl: z.number().optional(),
          creation_time: z.string().optional(),
        })
        .nullable()
        .optional(),
    })
    const parsed = wrapInfoSchema.parse(json)
    const token = parsed.wrap_info?.token
    if (!token) {
      throw new OpenBaoError(500, ['Empty wrapping token response'], 'sys/wrapping/wrap')
    }
    return {
      token,
      ttl: parsed.wrap_info?.ttl ?? 0,
      creationTime: parsed.wrap_info?.creation_time ?? '',
    }
  }

  async lookupWrappedToken(wrappingToken: string): Promise<{
    creationTime: string
    creationTtl: number
    creationPath: string
  }> {
    const lookupClient = new OpenBaoClient({
      baseUrl: this.baseUrl,
      token: wrappingToken.trim(),
      namespace: this.namespace,
    })
    const lookupSchema = z.object({
      creation_time: z.string().optional().default(''),
      creation_ttl: z.number().optional().default(0),
      creation_path: z.string().optional().default(''),
    })
    const res = await lookupClient.requestEnvelope('sys/wrapping/lookup', lookupSchema, {
      method: 'POST',
      body: {},
    })
    return {
      creationTime: res.data?.creation_time ?? '',
      creationTtl: res.data?.creation_ttl ?? 0,
      creationPath: res.data?.creation_path ?? '',
    }
  }

  async unwrapSecret(wrappingToken: string): Promise<Record<string, string>> {
    const unwrapClient = new OpenBaoClient({
      baseUrl: this.baseUrl,
      token: wrappingToken.trim(),
      namespace: this.namespace,
    })
    const res = await unwrapClient.requestEnvelope('sys/wrapping/unwrap', z.unknown(), {
      method: 'POST',
      body: {},
    })
    const rawData = res.data
    if (!rawData || typeof rawData !== 'object') return {}
    const nested = (rawData as Record<string, unknown>).data
    const data =
      nested && typeof nested === 'object' ? nested : (rawData as Record<string, unknown>)
    const result: Record<string, string> = {}
    for (const [key, value] of Object.entries(data)) {
      if (value === null || value === undefined) continue
      result[key] = typeof value === 'string' ? value : JSON.stringify(value)
    }
    return result
  }

  // -------------------------------------------------------------------------
  // Transit Engine
  // -------------------------------------------------------------------------

  async listTransitKeys(mount: string): Promise<string[]> {
    const cleanMount = normalizeMountPath(mount)
    try {
      const res = await this.requestEnvelope(
        `${cleanMount}/keys?list=true`,
        transitKeyListDataSchema,
      )
      return res.data?.keys ?? []
    } catch (err) {
      if (err instanceof OpenBaoError && err.isNotFound) return []
      throw err
    }
  }

  async readTransitKey(mount: string, name: string): Promise<TransitKeyInfo> {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/keys/${encodeURIComponent(name)}`,
      transitKeyReadDataSchema,
    )
    if (!res.data) {
      throw new OpenBaoError(404, ['Transit key not found'], `${cleanMount}/keys/${name}`)
    }
    return res.data
  }

  async createTransitKey(mount: string, name: string, type: string): Promise<void> {
    const cleanMount = normalizeMountPath(mount)
    await this.requestRaw(`${cleanMount}/keys/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: { type },
    })
  }

  async rotateTransitKey(mount: string, name: string): Promise<void> {
    const cleanMount = normalizeMountPath(mount)
    await this.requestRaw(`${cleanMount}/keys/${encodeURIComponent(name)}/rotate`, {
      method: 'POST',
      body: {},
    })
  }

  async transitEncrypt(mount: string, key: string, plaintextB64: string, contextB64?: string) {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/encrypt/${encodeURIComponent(key)}`,
      transitEncryptDataSchema,
      {
        method: 'POST',
        body: {
          plaintext: plaintextB64,
          ...(contextB64 ? { context: contextB64 } : {}),
        },
      },
    )
    if (!res.data) {
      throw new OpenBaoError(
        500,
        ['Empty transit encrypt response'],
        `${cleanMount}/encrypt/${key}`,
      )
    }
    return res.data
  }

  async transitDecrypt(mount: string, key: string, ciphertext: string, contextB64?: string) {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/decrypt/${encodeURIComponent(key)}`,
      transitDecryptDataSchema,
      {
        method: 'POST',
        body: {
          ciphertext,
          ...(contextB64 ? { context: contextB64 } : {}),
        },
      },
    )
    if (!res.data) {
      throw new OpenBaoError(
        500,
        ['Empty transit decrypt response'],
        `${cleanMount}/decrypt/${key}`,
      )
    }
    return res.data
  }

  async transitSign(mount: string, key: string, inputB64: string, hashAlgorithm?: string) {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/sign/${encodeURIComponent(key)}`,
      transitSignDataSchema,
      {
        method: 'POST',
        body: {
          input: inputB64,
          ...(hashAlgorithm ? { hash_algorithm: hashAlgorithm } : {}),
        },
      },
    )
    if (!res.data) {
      throw new OpenBaoError(500, ['Empty transit sign response'], `${cleanMount}/sign/${key}`)
    }
    return res.data
  }

  async transitVerify(
    mount: string,
    key: string,
    inputB64: string,
    signature: string,
    hashAlgorithm?: string,
  ): Promise<boolean> {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/verify/${encodeURIComponent(key)}`,
      transitVerifyDataSchema,
      {
        method: 'POST',
        body: {
          input: inputB64,
          signature,
          ...(hashAlgorithm ? { hash_algorithm: hashAlgorithm } : {}),
        },
      },
    )
    return res.data?.valid ?? false
  }

  async transitHmac(mount: string, key: string, inputB64: string, algorithm = 'sha2-256') {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/hmac/${encodeURIComponent(key)}/${algorithm}`,
      transitHmacDataSchema,
      {
        method: 'POST',
        body: { input: inputB64 },
      },
    )
    if (!res.data) {
      throw new OpenBaoError(500, ['Empty transit hmac response'], `${cleanMount}/hmac/${key}`)
    }
    return res.data
  }

  // -------------------------------------------------------------------------
  // PKI Engine
  // -------------------------------------------------------------------------

  async listPkiRoles(mount: string): Promise<string[]> {
    const cleanMount = normalizeMountPath(mount)
    try {
      const res = await this.requestEnvelope(`${cleanMount}/roles?list=true`, pkiListDataSchema)
      return res.data?.keys ?? []
    } catch (err) {
      if (err instanceof OpenBaoError && err.isNotFound) return []
      throw err
    }
  }

  async readPkiRole(mount: string, role: string): Promise<PkiRole> {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/roles/${encodeURIComponent(role)}`,
      pkiRoleDataSchema,
    )
    if (!res.data) {
      throw new OpenBaoError(404, ['PKI role not found'], `${cleanMount}/roles/${role}`)
    }
    return res.data
  }

  async issuePkiCert(params: {
    mount: string
    role: string
    commonName: string
    altNames?: string
    ipSans?: string
    ttl?: string
  }): Promise<PkiIssuedCert> {
    const cleanMount = normalizeMountPath(params.mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/issue/${encodeURIComponent(params.role)}`,
      pkiIssueDataSchema,
      {
        method: 'POST',
        body: {
          common_name: params.commonName,
          ...(params.altNames?.trim() ? { alt_names: params.altNames.trim() } : {}),
          ...(params.ipSans?.trim() ? { ip_sans: params.ipSans.trim() } : {}),
          ...(params.ttl?.trim() ? { ttl: params.ttl.trim() } : {}),
        },
      },
    )
    if (!res.data) {
      throw new OpenBaoError(
        500,
        ['Empty PKI issue response'],
        `${cleanMount}/issue/${params.role}`,
      )
    }
    return res.data
  }

  async listPkiCerts(mount: string): Promise<string[]> {
    const cleanMount = normalizeMountPath(mount)
    try {
      const res = await this.requestEnvelope(`${cleanMount}/certs?list=true`, pkiListDataSchema)
      return res.data?.keys ?? []
    } catch (err) {
      if (err instanceof OpenBaoError && err.isNotFound) return []
      throw err
    }
  }

  async readPkiCert(mount: string, serial: string): Promise<PkiCertRecord> {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/cert/${encodeURIComponent(serial)}`,
      pkiCertReadDataSchema,
    )
    if (!res.data) {
      throw new OpenBaoError(404, ['Certificate not found'], `${cleanMount}/cert/${serial}`)
    }
    return res.data
  }

  async revokePkiCert(mount: string, serialNumber: string) {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(`${cleanMount}/revoke`, pkiRevokeDataSchema, {
      method: 'POST',
      body: { serial_number: serialNumber },
    })
    return res.data
  }

  // -------------------------------------------------------------------------
  // Database Engine
  // -------------------------------------------------------------------------

  async listDbRoles(mount: string): Promise<string[]> {
    const cleanMount = normalizeMountPath(mount)
    try {
      const res = await this.requestEnvelope(`${cleanMount}/roles?list=true`, dbListRolesDataSchema)
      return res.data?.keys ?? []
    } catch (err) {
      if (err instanceof OpenBaoError && err.isNotFound) return []
      throw err
    }
  }

  async readDbRole(mount: string, role: string): Promise<DbRole> {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/roles/${encodeURIComponent(role)}`,
      dbRoleDataSchema,
    )
    if (!res.data) {
      throw new OpenBaoError(404, ['Database role not found'], `${cleanMount}/roles/${role}`)
    }
    return res.data
  }

  async generateDbCreds(mount: string, role: string): Promise<DynamicDbCredentials> {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/creds/${encodeURIComponent(role)}`,
      dbCredsDataSchema,
    )
    if (!res.data) {
      throw new OpenBaoError(500, ['Empty database creds response'], `${cleanMount}/creds/${role}`)
    }
    return {
      leaseId: res.leaseId,
      leaseDuration: res.leaseDuration,
      renewable: res.renewable,
      username: res.data.username,
      password: res.data.password,
    }
  }

  // --- Access control (identities, auth methods, sys mounts) — added block ---
  async listIdentityEntities(): Promise<IdentityEntitySummary[]> {
    try {
      const res = await this.requestEnvelope(
        'identity/entity/id?list=true',
        z.record(z.string(), z.unknown()),
      )
      return parseIdentityEntityList(res.data)
    } catch (err) {
      if (err instanceof OpenBaoError && err.isNotFound) return []
      throw err
    }
  }

  async readIdentityEntity(id: string): Promise<IdentityEntityDetail> {
    const res = await this.requestEnvelope(
      `identity/entity/id/${encodeURIComponent(id)}`,
      z.record(z.string(), z.unknown()),
    )
    if (!res.data) {
      throw new OpenBaoError(404, ['Identity entity not found'], `identity/entity/id/${id}`)
    }
    return parseIdentityEntityDetail(res.data)
  }

  async listIdentityGroups(): Promise<IdentityGroupSummary[]> {
    try {
      const res = await this.requestEnvelope(
        'identity/group/id?list=true',
        z.record(z.string(), z.unknown()),
      )
      return parseIdentityGroupList(res.data)
    } catch (err) {
      if (err instanceof OpenBaoError && err.isNotFound) return []
      throw err
    }
  }

  async readIdentityGroup(id: string): Promise<IdentityGroupDetail> {
    const res = await this.requestEnvelope(
      `identity/group/id/${encodeURIComponent(id)}`,
      z.record(z.string(), z.unknown()),
    )
    if (!res.data) {
      throw new OpenBaoError(404, ['Identity group not found'], `identity/group/id/${id}`)
    }
    return parseIdentityGroupDetail(res.data)
  }

  async listAuthMethods(): Promise<AuthMethodEntry[]> {
    const res = await this.requestEnvelope('sys/auth', z.record(z.string(), z.unknown()))
    return parseMountRecordList(res.data, 'auth')
  }

  async listSysMounts(): Promise<SysMountEntry[]> {
    const res = await this.requestEnvelope('sys/mounts', z.record(z.string(), z.unknown()))
    return parseMountRecordList(res.data, 'sys')
  }
  // --- End Access control added block ---

  // --- Critique round 1 added block (identity group create) ---
  async createIdentityGroup(name: string): Promise<void> {
    await this.requestRaw('identity/group', {
      method: 'POST',
      body: { name },
    })
  }
  // --- End critique round 1 added block ---

  // --- Engines added block (Transit rewrap, PKI issuer/CRL) ---

  async transitRewrap(mount: string, key: string, ciphertext: string, contextB64?: string) {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/rewrap/${encodeURIComponent(key)}`,
      z.object({
        ciphertext: z.string(),
        key_version: z.number().optional(),
      }),
      {
        method: 'POST',
        body: {
          ciphertext,
          ...(contextB64 ? { context: contextB64 } : {}),
        },
      },
    )
    if (!res.data) {
      throw new OpenBaoError(500, ['Empty transit rewrap response'], `${cleanMount}/rewrap/${key}`)
    }
    return res.data
  }

  async readPkiIssuer(mount: string, issuer = 'default') {
    const cleanMount = normalizeMountPath(mount)
    const res = await this.requestEnvelope(
      `${cleanMount}/issuer/${encodeURIComponent(issuer)}`,
      z.object({
        certificate: z.string(),
        ca_chain: z.array(z.string()).optional(),
        issuer_id: z.string().optional(),
        issuer_name: z.string().optional(),
        crl_distribution_points: z.array(z.string()).optional(),
        ocsp_servers: z.array(z.string()).optional(),
        usage: z.string().optional(),
      }),
    )
    if (!res.data) {
      throw new OpenBaoError(404, ['PKI issuer not found'], `${cleanMount}/issuer/${issuer}`)
    }
    return res.data
  }

  async readPkiCrlPem(mount: string): Promise<string> {
    const cleanMount = normalizeMountPath(mount)
    const apiPath = `${cleanMount}/crl/pem`
    const headers: Record<string, string> = {}
    if (this.token) headers['X-Vault-Token'] = this.token
    if (this.namespace) headers['X-Vault-Namespace'] = this.namespace
    const res = await fetch(this.buildUrl(apiPath), { headers })
    const text = await res.text()
    if (!res.ok) {
      let errors: string[] = []
      try {
        const parsed = baoErrorPayloadSchema.safeParse(JSON.parse(text))
        if (parsed.success) errors = parsed.data.errors
      } catch {
        errors = []
      }
      throw new OpenBaoError(res.status, errors, apiPath)
    }
    return text
  }
  // --- End Engines added block ---
}

export function encodeUtf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const b of bytes) {
    binary += String.fromCharCode(b)
  }
  return btoa(binary)
}

export function decodeUtf8Base64(b64: string): string {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

// --- Access control types & parsing — added block (sys/policies write/delete already exist above) ---
export interface IdentityAlias {
  id: string
  name: string
  mountPath: string
  mountType: string
}

export interface IdentityEntitySummary {
  id: string
  name: string
  aliases: IdentityAlias[]
}

export interface IdentityEntityDetail {
  id: string
  name: string
  policies: string[]
  aliases: IdentityAlias[]
  disabled: boolean
  metadata: Record<string, string>
  groupIds: string[]
}

export interface IdentityGroupSummary {
  id: string
  name: string
  type: string
  aliasName: string
  memberEntityIds: string[]
  memberGroupIds: string[]
}

export interface IdentityGroupDetail {
  id: string
  name: string
  type: string
  alias: string
  policies: string[]
  memberEntityIds: string[]
  memberGroupIds: string[]
  disabled: boolean
}

export interface AuthMethodEntry {
  path: string
  type: string
  description: string
  accessor: string
  defaultLeaseTtl: number
  maxLeaseTtl: number
  local: boolean
  sealWrap: boolean
}

export interface SysMountEntry {
  path: string
  type: string
  description: string
  accessor: string
  pluginVersion: string
  runningPluginVersion: string
  defaultLeaseTtl: number
  maxLeaseTtl: number
  local: boolean
  sealWrap: boolean
  optionsVersion: string
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function asStringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, val] of Object.entries(asRecord(value))) {
    if (typeof val === 'string') out[key] = val
  }
  return out
}

function parseIdentityAliases(value: unknown): IdentityAlias[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => {
    const rec = asRecord(item)
    return {
      id: asString(rec.id),
      name: asString(rec.name),
      mountPath: asString(rec.mount_path),
      mountType: asString(rec.mount_type),
    }
  })
}

function parseIdentityEntityList(data: Record<string, unknown> | null): IdentityEntitySummary[] {
  if (!data) return []
  const keys = asStringArray(data.keys)
  const keyInfo = asRecord(data.key_info)
  const ids = keys.length > 0 ? keys : Object.keys(keyInfo)
  return ids
    .map((id) => {
      const info = asRecord(keyInfo[id])
      return {
        id,
        name: asString(info.name) || id,
        aliases: parseIdentityAliases(info.aliases),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

function parseIdentityEntityDetail(data: Record<string, unknown>): IdentityEntityDetail {
  return {
    id: asString(data.id),
    name: asString(data.name),
    policies: asStringArray(data.policies),
    aliases: parseIdentityAliases(data.aliases),
    disabled: data.disabled === true,
    metadata: asStringRecord(data.metadata),
    groupIds: asStringArray(data.group_ids),
  }
}

function parseGroupAlias(value: unknown): string {
  const rec = asRecord(value)
  return asString(rec.name)
}

function parseIdentityGroupList(data: Record<string, unknown> | null): IdentityGroupSummary[] {
  if (!data) return []
  const keys = asStringArray(data.keys)
  const keyInfo = asRecord(data.key_info)
  const ids = keys.length > 0 ? keys : Object.keys(keyInfo)
  return ids
    .map((id) => {
      const info = asRecord(keyInfo[id])
      return {
        id,
        name: asString(info.name) || id,
        type: asString(info.type),
        aliasName: parseGroupAlias(info.alias),
        memberEntityIds: asStringArray(info.member_entity_ids),
        memberGroupIds: asStringArray(info.member_group_ids),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

function parseIdentityGroupDetail(data: Record<string, unknown>): IdentityGroupDetail {
  return {
    id: asString(data.id),
    name: asString(data.name),
    type: asString(data.type),
    alias: parseGroupAlias(data.alias),
    policies: asStringArray(data.policies),
    memberEntityIds: asStringArray(data.member_entity_ids),
    memberGroupIds: asStringArray(data.member_group_ids),
    disabled: data.disabled === true,
  }
}

function parseMountRecordList(
  data: Record<string, unknown> | null,
  kind: 'auth' | 'sys',
): AuthMethodEntry[] & SysMountEntry[] {
  void kind
  if (!data) return [] as AuthMethodEntry[] & SysMountEntry[]
  const entries = Object.entries(data)
    .map(([path, raw]) => {
      const rec = asRecord(raw)
      const config = asRecord(rec.config)
      const options = rec.options
      const optionsVersion =
        options && typeof options === 'object' && !Array.isArray(options)
          ? String((options as Record<string, unknown>).version ?? '')
          : ''
      return {
        path,
        type: asString(rec.type),
        description: asString(rec.description),
        accessor: asString(rec.accessor),
        pluginVersion: asString(rec.plugin_version),
        runningPluginVersion: asString(rec.running_plugin_version),
        defaultLeaseTtl: asNumber(config.default_lease_ttl),
        maxLeaseTtl: asNumber(config.max_lease_ttl),
        local: rec.local === true,
        sealWrap: rec.seal_wrap === true,
        optionsVersion,
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
  return entries as AuthMethodEntry[] & SysMountEntry[]
}
// --- End Access control added block ---
